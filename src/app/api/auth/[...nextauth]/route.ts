import NextAuth, { type NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import type { JWT } from "next-auth/jwt";
import { db } from "@/lib/db";
import bcrypt from "bcryptjs";
import {
  getAuthorizeIp,
  isLoginLocked,
  recordLoginFailure,
  resetLoginAttempts,
} from "@/lib/login-lockout";

const secret = process.env.NEXTAUTH_SECRET;
if (!secret) {
  // Falla en voz alta: jamás arrancar con secreto por defecto (RNF-11)
  throw new Error("NEXTAUTH_SECRET no está definido");
}

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const hasGoogle = !!googleClientId && !!googleClientSecret;

if (process.env.NODE_ENV === "production" && !hasGoogle) {
  // Login/registro online depende de Google (Fase 1 Google-first):
  // fallar en voz alta en lugar de arrancar sin el proveedor.
  throw new Error(
    "GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET son obligatorios en producción"
  );
}

/** Inactividad máxima por rol y frecuencia de re-sellado (5 min).
 *  Admin 30 min (CA-29: panel sensible); resto 30 días (UX web/móvil). */
export const ADMIN_INACTIVITY_LIMIT_S = 30 * 60;
export const USER_INACTIVITY_LIMIT_S = 30 * 24 * 3600;
export const ACTIVITY_WRITE_THROTTLE_S = 5 * 60;

function limitFor(role?: string): number {
  return role === "admin" ? ADMIN_INACTIVITY_LIMIT_S : USER_INACTIVITY_LIMIT_S;
}

/**
 * Lógica de login con credenciales + bloqueo CA-22.
 * Exportada para tests (ver nota en el provider).
 */
export async function authorizeCredentials(
  credentials: Record<"email" | "password", string> | undefined,
  req?: unknown
) {
  if (!credentials?.email || !credentials?.password) return null;

  const email = credentials.email.trim();
  const ip = getAuthorizeIp(req);

  // Bloqueo CA-22: indistinguible del fallo (mismo null, sin consulta).
  if (isLoginLocked(email, ip)) return null;

  const user = await db.user.findUnique({
    where: { email: credentials.email },
  });

  if (!user) {
    recordLoginFailure(email, ip);
    return null;
  }

  // For demo: allow plain text comparison or bcrypt
  let isValid = false;
  if (user.password) {
    try {
      isValid = await bcrypt.compare(credentials.password, user.password);
    } catch {
      // Fail closed: a non-bcrypt or invalid hash never authenticates.
      // (Previously this fell back to plaintext comparison; see audit finding.)
      isValid = false;
    }
  }

  if (!isValid) {
    recordLoginFailure(email, ip);
    return null;
  }

  resetLoginAttempts(email, ip);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

/**
 * Upsert compartido para login Google (Fase Google-first).
 * Busca por email normalizado (trim+lowercase); si existe y le falta
 * `emailVerified` la marca; si no existe la crea verificada con rol user.
 * Exportada para tests, igual que `authorizeCredentials`.
 */
export async function upsertGoogleUser(
  email: string,
  profileName?: string | null
) {
  const normalized = email.trim().toLowerCase();
  const existing = await db.user.findUnique({ where: { email: normalized } });
  if (existing) {
    if (!existing.emailVerified) {
      return await db.user.update({
        where: { id: existing.id },
        data: { emailVerified: new Date() },
      });
    }
    return existing;
  }
  return await db.user.create({
    data: {
      email: normalized,
      name: profileName ?? null,
      role: "user",
      emailVerified: new Date(),
    },
  });
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      // OJO: el factory deja authorize=()=>null en el objeto crudo; el core
      // de NextAuth fusiona `options` en runtime. Se exporta la función para
      // testearla directo sin depender de ese merge interno.
      authorize: authorizeCredentials,
    }),
    // Google-first (Fase 1): obligatorio en producción, opcional en dev.
    ...(googleClientId && googleClientSecret
      ? [
          GoogleProvider({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          }),
        ]
      : []),
  ],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    // B1.2/B1.3: credenciales exigen email verificado. Google crea la cuenta
    // ya verificada al primer login (rol user, jamás admin).
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const rawEmail =
          user?.email ??
          (profile as { email?: string } | undefined)?.email;
        if (!rawEmail?.trim()) return false;
        const rawName =
          user?.name ??
          (profile as { name?: string } | undefined)?.name ??
          null;
        try {
          await upsertGoogleUser(rawEmail, rawName);
          return true;
        } catch {
          return false;
        }
      }
      if (account?.provider !== "credentials") return true;
      if (!user?.email) return false;
      try {
        const dbUser = await db.user.findUnique({
          where: { email: user.email },
          select: { emailVerified: true },
        });
        return !!dbUser?.emailVerified;
      } catch {
        return false;
      }
    },
    async jwt({ token, user, account, profile }) {
      const now = Math.floor(Date.now() / 1000);

      // Google-first: el `user.id` del primer login es el `sub` de Google,
      // no el id de BD. Resolver el registro BD y sellar id/role reales.
      // Sin email o si la BD falla: null destruye la sesión inválida.
      if (account?.provider === "google") {
        const rawEmail =
          user?.email ??
          (profile as { email?: string } | undefined)?.email;
        if (!rawEmail?.trim()) {
          return null as unknown as JWT;
        }
        try {
          const rawName =
            user?.name ??
            (profile as { name?: string } | undefined)?.name ??
            null;
          const dbUser = await upsertGoogleUser(rawEmail, rawName);
          token.id = dbUser.id;
          token.role = dbUser.role;
          (token as JWT & { lastActivity?: number }).lastActivity = now;
          return token;
        } catch {
          return null as unknown as JWT;
        }
      }

      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
        (token as JWT & { lastActivity?: number }).lastActivity = now;
        return token;
      }

      const last =
        typeof (token as JWT & { lastActivity?: unknown }).lastActivity ===
        "number"
          ? ((token as JWT & { lastActivity?: number }).lastActivity as number)
          : now;
      const limit = limitFor(
        (token as JWT & { role?: string }).role as string | undefined
      );

      if (now - last > limit) {
        // Sesión expirada por inactividad: devolver null la destruye (NextAuth v4)
        return null as unknown as JWT;
      }

      // Re-sella la cookie como máximo cada 5 min (evita firmarla en cada request)
      if (now - last > ACTIVITY_WRITE_THROTTLE_S) {
        (token as JWT & { lastActivity?: number }).lastActivity = now;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
        (session.user as { role?: string }).role = token.role as string;
      }
      return session;
    },
  },
  pages: {
    // We use a custom modal, not a dedicated page
    signIn: "/",
  },
  secret,
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
