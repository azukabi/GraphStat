export {};

declare global {
  interface Window {
    gs: {
      openDialog(): Promise<string | null>;
      readFile(p: string): Promise<Uint8Array>;
      shortcutsList(): Promise<{ cmd: string; label: string; builtIn: string; current: string }[]>;
      shortcutsSet(map: Record<string, string>): Promise<{ cmd: string; label: string; builtIn: string; current: string }[]>;
      recentList(): Promise<{ path: string; name: string; folder: string; mtime: number }[]>;
      importPick(): Promise<{ name: string; path?: string; bytes: Uint8Array } | null>;
      bigPick(): Promise<{ name: string; path: string; size: number; head: string[]; delimiter: string } | null>;
      bigCount(path: string): Promise<number>;
      bigRead(o: {
        path: string;
        delimiter: string;
        header?: boolean;
        maxRows?: number;
        step?: number;
        chance?: number;
        skip?: number;
        seed?: number;
        test?: 'none' | 'contains' | 'equals' | 'notEmpty' | 'gt' | 'lt' | 'between';
        column?: number;
        value?: string;
        value2?: string;
      }): Promise<{ grid: string[][]; rowsRead: number; matched: number; kept: number; truncated: boolean }>;
      importPickFolder(): Promise<{ folder: string; files: { name: string; path: string; bytes: Uint8Array }[]; more: number } | null>;
      cliWrite(name: string, bytes: Uint8Array): Promise<string>;
      cliDone?(msg: string): void;
      onCliExport?(fn: (job: { file: string; formats: string[]; dpi: number }) => void): () => void;
      linkRead(path: string): Promise<{ name: string; bytes: Uint8Array; mtime: number }>;
      linkWatch(paths: string[]): Promise<boolean>;
      onLinkChanged(fn: (path: string) => void): () => void;
      saveDialog(name: string): Promise<string | null>;
      writeFile(p: string, bytes: Uint8Array): Promise<boolean>;
      autosaveWrite(id: string, bytes: Uint8Array): Promise<void>;
      autosaveClear(id: string): Promise<void>;
      autosaveList(): Promise<{ id: string; mtime: number }[]>;
      autosaveRead(id: string): Promise<Uint8Array>;
      libraryList(kind: 'template' | 'method'): Promise<{ name: string; mtime: number }[]>;
      libraryWrite(kind: 'template' | 'method', name: string, bytes: Uint8Array): Promise<string>;
      libraryRead(kind: 'template' | 'method', name: string): Promise<Uint8Array>;
      libraryDelete(kind: 'template' | 'method', name: string): Promise<boolean>;
      exportSave(o: { defaultName: string; ext: string; bytes: Uint8Array }): Promise<string | null>;
      exportPdf(o: { svg: string; widthPt: number; heightPt: number }): Promise<Uint8Array>;
      reportPdf(o: { html: string; pageSize?: 'A4' | 'Letter' }): Promise<Uint8Array>;
      exportPdfPages(o: { pages: { svg: string; widthPt: number; heightPt: number }[] }): Promise<Uint8Array>;
      exportPickFolder(): Promise<string | null>;
      exportWriteInFolder(o: { folder: string; name: string; bytes: Uint8Array }): Promise<string>;
      copyImage(o: { png: Uint8Array; svg?: Uint8Array; widthPx?: number; heightPx?: number }): Promise<string>;
      editCommand(cmd: 'cut' | 'copy' | 'paste'): Promise<void>;
      printSvgs(o: { pages: { svg: string; landscape?: boolean }[] }): Promise<string>;
      pickImage(): Promise<{ name: string; bytes: Uint8Array } | null>;
      openLink(key: 'releases' | 'issues' | 'repo'): Promise<boolean>;
      confirmClose(o: { dirty: boolean; title: string }): Promise<'save' | 'discard' | 'cancel'>;
      closeNow(): void;
      setTitle(t: string): void;
      info(): Promise<{ version: string; platform: string }>;
      onMenu(fn: (cmd: string) => void): () => void;
      onOpenPath(fn: (p: string) => void): () => void;
      onRequestClose(fn: () => void): () => void;
    };
  }
}
