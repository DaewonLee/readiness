export type Access = 'view' | 'edit';

export interface UserProfile {
  email: string;
  name: string;
  givenName: string;
  isAdmin: boolean;
  tabs: { name: string; access: Access }[];
}

/** A sheet column. c is its 1-based number in the sheet; name is its header (may be empty). */
export interface Column {
  c: number;
  name: string;
  letter: string;
}

/** A sheet row: r is its row number, v maps column number to displayed text (empty cells left out). */
export interface Row {
  id: string;
  r: number;
  v: Record<number, string>;
  /** Columns whose value comes from a formula (read-only in the app). */
  f?: number[];
}

export interface Photo {
  id: string;
  caption: string;
  uploadedBy: string;
  uploadedAt: string;
}

/** Column numbers used to show a row compactly; 0 means "not set". */
export interface TabSettings {
  label: number[];
  badge: number;
  subtitle: number[];
}

export interface TabData {
  tab: string;
  access: Access;
  settings: TabSettings;
  columns: Column[];
  rows: Row[];
  photos: Record<string, Photo[]>;
}

export interface Change {
  c: number;
  /** The column's header as the app saw it; the server refuses the change if it moved. */
  name: string;
  from: string;
  to: string;
}
