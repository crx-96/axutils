import { isHexColor } from "../check/reg.js";

/**
 * 将两个六位十六进制颜色按比例进行 RGB 通道线性插值，不作色彩空间或透明度转换。
 *
 * @param color 起始色，仅接受 #RRGGBB，十六进制字母大小写均可。
 * @param target 目标色，格式与起始色相同，不接受三位简写、alpha 或空白。
 * @param amount 目标色占比，必须是 [0, 1] 内的有限数字；0 为起始色，1 为目标色。
 * @returns 每个通道经 Math.round 取整、补齐两位的小写 #rrggbb 字符串。
 * @throws {TypeError} 颜色格式不合法，或 amount 不是有限数字；在计算前同步抛出。
 * @throws {RangeError} amount 超出 [0, 1]，不会自动截断。
 */
export const mixRgbColor = (color: string, target: string, amount: number): string => {
  // 复用现有格式检查并限定七字符，排除三位简写和末尾换行等非严格输入。
  if (!isHexColor(color) || color.length !== 7) {
    throw new TypeError("color 必须是 #RRGGBB 颜色");
  }
  if (!isHexColor(target) || target.length !== 7) {
    throw new TypeError("target 必须是 #RRGGBB 颜色");
  }
  if (!Number.isFinite(amount)) throw new TypeError("amount 必须是有限数字");
  if (amount < 0 || amount > 1) throw new RangeError("amount 必须在 [0, 1] 范围内");

  // 两个 24 位整数一次解析全部通道，保持原通道插值顺序及 Math.round 取整，使合法输入的结果完全一致。
  const source = Number.parseInt(color.slice(1), 16);
  const dest = Number.parseInt(target.slice(1), 16);
  let mixed = 0;
  for (const shift of [16, 8, 0]) {
    const sourceChannel = (source >> shift) & 0xff;
    const targetChannel = (dest >> shift) & 0xff;
    mixed = (mixed << 8) | Math.round(sourceChannel + (targetChannel - sourceChannel) * amount);
  }
  // 每个通道的取整结果都落在 0–255，拼接后始终是六位小写十六进制颜色。
  return `#${mixed.toString(16).padStart(6, "0")}`;
};
