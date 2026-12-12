export type Algorithm = "SHA1" | "SHA256" | "SHA512";

export type MfaEntry = {
  id: number;
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: Algorithm;
  digits: 6 | 8;
  period: number;
  createdAt: string;
  shareActive?: boolean;
  shareExpiresAt?: string | null;
};

export type SharedOtp = {
  issuer: string;
  accountName: string;
  code: string;
  remaining: number;
  period: number;
  serverTime: number;
  codeExpiresInMs?: number;
  expiresAt: string | null;
};

export type LoginProvider = "qitian" | "frienden";
export type Identity = { provider: LoginProvider | "github"; username: string; email: string };
export type User = { id: string; displayName: string; avatarUrl: string; identities: Identity[] };

export function shareExpiry(expiresAt?: string | null): string {
  if (expiresAt === undefined) return "可随时撤销";
  if (expiresAt === null) return "有效至手动撤销";
  return `有效至 ${new Date(expiresAt).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}`;
}
