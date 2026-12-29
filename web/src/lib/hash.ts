import { type Hex, keccak256, stringToHex } from "viem";

/** Fingerprint of a file. If no file is given, the link itself is hashed. */
export const hashFile = async (file: File): Promise<Hex> =>
  keccak256(new Uint8Array(await file.arrayBuffer()));
export const hashLink = (link: string): Hex => keccak256(stringToHex(link));
