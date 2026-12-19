export type Palette = Record<
  "primary" | "on-primary" | "surface" | "on-surface" | "accent",
  string
>;
export type Face = {
  fontFamily: string;
  fontSize: string;
  fontWeight: number;
  lineHeight: string;
};
export type Candidates = {
  name: string;
  url: string;
  logo?: string;
  copy: string;
  headline: string;
  cta: string;
  colors: { hex: string; area: number; uses: string[] }[];
  palette: Palette;
  typography: { headline: Face; body: Face; label: Face };
  radius: number;
  spacing: number[];
};
export type Kit = Candidates & {
  voice: string;
  guidance: string;
  verification: string;
};
export type Metric = {
  stage: string;
  backend: string;
  firstMs: number | null;
  totalMs: number;
  input: number | null;
  output: number | null;
  status: string;
};
