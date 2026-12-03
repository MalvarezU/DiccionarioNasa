import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  getR2Client,
  r2Bucket,
  publicUrl,
  putObject,
  deleteObject,
  objectExists,
  getObjectBytes,
  signUpload,
  signRead,
  __resetR2ClientForTests,
} from "./r2"
import { S3Client } from "@aws-sdk/client-s3"

const { sendMock, getSignedUrlMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  getSignedUrlMock: vi.fn(),
}))

vi.mock("@aws-sdk/client-s3", () => {
  const S3Client = vi.fn(function () { return { send: sendMock } })
  const PutObjectCommand = vi.fn(function (input: unknown) { return { ...(input as object), __type: "PutObjectCommand" } })
  const GetObjectCommand = vi.fn(function (input: unknown) { return { ...(input as object), __type: "GetObjectCommand" } })
  const DeleteObjectCommand = vi.fn(function (input: unknown) { return { ...(input as object), __type: "DeleteObjectCommand" } })
  const HeadObjectCommand = vi.fn(function (input: unknown) { return { ...(input as object), __type: "HeadObjectCommand" } })
  return { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand }
})

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: getSignedUrlMock,
}))

const ENV = {
  R2_ACCOUNT_ID: "acct",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET: "bucket",
  R2_PUBLIC_BASE_URL: "https://cdn.example.com/",
}

function stubEnv(overrides: Record<string, string | undefined> = {}) {
  for (const [k, v] of Object.entries({ ...ENV, ...overrides })) {
    if (v === undefined) {
      delete process.env[k]
    } else {
      vi.stubEnv(k, v)
    }
  }
}

describe("r2", () => {
  beforeEach(() => {
    sendMock.mockReset()
    getSignedUrlMock.mockReset()
    __resetR2ClientForTests()
    stubEnv()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    __resetR2ClientForTests()
  })

  it("requiredEnv throws when a var is missing", () => {
    vi.unstubAllEnvs()
    stubEnv({ R2_BUCKET: undefined })
    expect(() => r2Bucket()).toThrow(/Falta variable de entorno R2_BUCKET/)
  })

  it("getR2Client caches the instance and resets", () => {
    const a = getR2Client()
    const b = getR2Client()
    expect(a).toBe(b)
    __resetR2ClientForTests()
    const c = getR2Client()
    expect(c).not.toBe(a)
  })

  it("getR2Client uses endpoint override (strips trailing slash)", () => {
    stubEnv({ R2_ENDPOINT_OVERRIDE: "http://localhost:9000/" })
    __resetR2ClientForTests()
    getR2Client()
    expect(S3Client).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "http://localhost:9000" })
    )
  })

  it("r2Bucket returns the bucket name", () => {
    expect(r2Bucket()).toBe("bucket")
  })

  it("publicUrl strips trailing slash from base", () => {
    expect(publicUrl("a/b.png")).toBe("https://cdn.example.com/a/b.png")
  })

  it("putObject calls send with PutObjectCommand", async () => {
    sendMock.mockResolvedValue({})
    const body = new Uint8Array([1, 2, 3])
    await putObject("k", body, "image/png")
    expect(sendMock).toHaveBeenCalledTimes(1)
    const arg = sendMock.mock.calls[0][0]
    expect(arg).toMatchObject({ Bucket: "bucket", Key: "k", Body: body, ContentType: "image/png" })
  })

  it("deleteObject calls send with DeleteObjectCommand", async () => {
    sendMock.mockResolvedValue({})
    await deleteObject("k")
    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(sendMock.mock.calls[0][0]).toMatchObject({ Bucket: "bucket", Key: "k" })
  })

  it("objectExists returns true on success", async () => {
    sendMock.mockResolvedValue({})
    expect(await objectExists("k")).toBe(true)
  })

  it("objectExists returns false on throw", async () => {
    sendMock.mockRejectedValue(new Error("boom"))
    expect(await objectExists("k")).toBe(false)
  })

  it("getObjectBytes returns Buffer on success", async () => {
    sendMock.mockResolvedValue({
      Body: { transformToByteArray: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])) },
    })
    const res = await getObjectBytes("k")
    expect(res).not.toBeNull()
    expect(Array.from(res as Buffer)).toEqual([1, 2, 3])
  })

  it("getObjectBytes returns null on NoSuchKey", async () => {
    sendMock.mockRejectedValue({ name: "NoSuchKey" })
    expect(await getObjectBytes("k")).toBeNull()
  })

  it("getObjectBytes returns null on NotFound (Code)", async () => {
    sendMock.mockRejectedValue({ Code: "NotFound" })
    expect(await getObjectBytes("k")).toBeNull()
  })

  it("getObjectBytes throws on other errors", async () => {
    sendMock.mockRejectedValue(new Error("network"))
    await expect(getObjectBytes("k")).rejects.toThrow("network")
  })

  it("signUpload uses getSignedUrl with default expiresIn 300", async () => {
    getSignedUrlMock.mockResolvedValue("https://signed.upload")
    const url = await signUpload("k", "image/png")
    expect(url).toBe("https://signed.upload")
    expect(getSignedUrlMock).toHaveBeenCalledTimes(1)
    const opts = getSignedUrlMock.mock.calls[0][2]
    expect(opts).toEqual({ expiresIn: 300 })
  })

  it("signUpload accepts custom expiresIn", async () => {
    getSignedUrlMock.mockResolvedValue("u")
    await signUpload("k", "image/png", 60)
    expect(getSignedUrlMock.mock.calls[0][2]).toEqual({ expiresIn: 60 })
  })

  it("signRead uses getSignedUrl with default expiresIn 3600", async () => {
    getSignedUrlMock.mockResolvedValue("https://signed.read")
    const url = await signRead("k")
    expect(url).toBe("https://signed.read")
    expect(getSignedUrlMock.mock.calls[0][2]).toEqual({ expiresIn: 3600 })
  })

  it("signRead accepts custom expiresIn", async () => {
    getSignedUrlMock.mockResolvedValue("u")
    await signRead("k", 120)
    expect(getSignedUrlMock.mock.calls[0][2]).toEqual({ expiresIn: 120 })
  })
})
