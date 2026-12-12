import * as OTPAuth from "otpauth";
import type { Algorithm, MfaEntry } from "../types";

export type EntryDraft = Pick<MfaEntry, "issuer" | "accountName" | "secret" | "algorithm" | "digits" | "period">;

export function parseOtpUri(value: string): EntryDraft {
  let parsed;
  try {
    parsed = OTPAuth.URI.parse(value.trim());
  } catch {
    throw new Error("无法读取此链接，请粘贴完整的 otpauth:// 链接。");
  }
  if (!(parsed instanceof OTPAuth.TOTP)) throw new Error("仅支持 TOTP 二维码");
  const algorithm = parsed.algorithm.toUpperCase() as Algorithm;
  if (!["SHA1", "SHA256", "SHA512"].includes(algorithm)) throw new Error("不支持该算法");
  if (![6, 8].includes(parsed.digits)) throw new Error("仅支持 6 位或 8 位验证码");
  return normalizeManualDraft({
    issuer: parsed.issuer || "未命名服务",
    accountName: parsed.label || "未命名账户",
    secret: parsed.secret.base32.replace(/=+$/g, ""),
    algorithm,
    digits: parsed.digits as 6 | 8,
    period: parsed.period
  });
}

export function normalizeManualDraft(input: EntryDraft): EntryDraft {
  const secret = input.secret.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/g, "");
  if (!/^[A-Z2-7]+$/.test(secret) || ![0, 2, 4, 5, 7].includes(secret.length % 8) || secret.length > 512) {
    throw new Error("请输入有效的 Base32 密钥，使用字母 A–Z 和数字 2–7。");
  }
  if (!input.issuer.trim() || !input.accountName.trim()) throw new Error("请填写服务商和账户名");
  if (input.issuer.trim().length > 160 || input.accountName.trim().length > 255) throw new Error("服务名称或账号太长，请缩短后再试。");
  if (!Number.isInteger(input.period) || input.period < 5 || input.period > 300) throw new Error("更新周期须为 5 至 300 秒的整数。");
  return { ...input, issuer: input.issuer.trim(), accountName: input.accountName.trim(), secret };
}

