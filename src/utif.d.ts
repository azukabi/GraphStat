declare module 'utif' {
  interface IFD {
    width: number;
    height: number;
    [tag: string]: unknown;
    t282?: number[];
  }
  const UTIF: {
    encodeImage(rgba: ArrayBuffer, w: number, h: number, metadata?: Record<string, unknown>): ArrayBuffer;
    decode(buf: ArrayBuffer | ArrayBufferLike): IFD[];
    decodeImage(buf: ArrayBuffer | ArrayBufferLike, ifd: IFD): void;
    toRGBA8(ifd: IFD): Uint8Array;
  };
  export default UTIF;
}
