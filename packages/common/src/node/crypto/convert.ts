import { toByteArray } from "../../internal/crypto/convert.js";

export type { Md5Input, Md5StringEncoding } from "../../internal/crypto/convert.js";
export {
  binaryStringToBytes,
  decodeBase64,
  decodeHex,
  normalizeMd5Input,
  toByteArray,
} from "../../internal/crypto/convert.js";

/**
 * Node 侧编码端接入 `Buffer`：零拷贝视图转换，解码端继续使用共享的严格校验实现，
 * 不把编码倍率外推到宽松的 `Buffer` 解码路径。
 */

/** 把字节数组编码为小写十六进制字符串。 */
export const bytesToHex = (bytes: readonly number[] | Uint8Array): string => {
  // Uint8Array 直接建零拷贝视图；其他输入先经统一字节校验复制。
  const normalizedBytes = bytes instanceof Uint8Array ? bytes : toByteArray(bytes);
  return Buffer.from(
    normalizedBytes.buffer,
    normalizedBytes.byteOffset,
    normalizedBytes.byteLength,
  ).toString("hex");
};

/** 把字节数组编码为标准 RFC 4648 base64 字符串。 */
export const bytesToBase64 = (bytes: readonly number[] | Uint8Array): string => {
  const normalizedBytes = bytes instanceof Uint8Array ? bytes : toByteArray(bytes);
  return Buffer.from(
    normalizedBytes.buffer,
    normalizedBytes.byteOffset,
    normalizedBytes.byteLength,
  ).toString("base64");
};
