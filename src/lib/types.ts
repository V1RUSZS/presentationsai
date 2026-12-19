export type Kind = "presentation" | "tour";
export type Layout = "cover" | "full" | "split-left" | "split-right" | "text" | "quote";
export type FontKey = "serif" | "sans" | "display" | "mono" | "rounded";
export type StyleKey = "minimal" | "bold" | "elegant" | "tech" | "playful" | "cinematic";

export type Theme = {
  name: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  headingFont: FontKey;
  bodyFont: FontKey;
  style: StyleKey;
  overlay: number;
};

export type SlideImage = {
  url: string;
  query?: string;
  credit?: string;
  source?: "commons" | "wikipedia" | "generated" | "user";
};

export type Slide = {
  id: string;
  layout: Layout;
  title: string;
  subtitle: string;
  body: string;
  bullets: string[];
  image: SlideImage | null;
  location: string;
  notes: string;
  hint?: string;
};

export type SlideFields = Partial<
  Pick<Slide, "layout" | "title" | "subtitle" | "body" | "bullets" | "location" | "notes">
>;

export type Action =
  | { type: "update_slide"; slide: number; fields: SlideFields }
  | {
      type: "add_slide";
      position?: number;
      slide: SlideFields & { imageQuery?: string; image?: SlideImage | null };
    }
  | { type: "delete_slide"; slide: number }
  | { type: "move_slide"; from: number; to: number }
  | { type: "set_image"; slide: number; query?: string; image?: SlideImage | null }
  | { type: "remove_image"; slide: number }
  | { type: "set_theme"; theme: Partial<Theme> }
  | { type: "set_title"; title: string };

export type Proposal = {
  id: string;
  title: string;
  description: string;
  actions: Action[];
  status: "pending" | "applied" | "dismissed";
};

export type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  ts: number;
  applied?: string[];
  proposals?: Proposal[];
  canUndo?: boolean;
  error?: boolean;
};

export type Doc = { title: string; theme: Theme; slides: Slide[] };

export type Project = {
  id: string;
  title: string;
  topic: string;
  kind: Kind;
  textMode: "ai" | "user";
  wishes: string;
  theme: Theme;
  slides: Slide[];
  chat: ChatMsg[];
  updatedAt: string;
};

export type StyleVariant = { name: string; description: string; theme: Theme };
export type StructureVariant = {
  name: string;
  description: string;
  slides: { title: string; purpose: string; layout: Layout }[];
};
export type Suggestions = {
  understanding: string;
  audience: string;
  titles: string[];
  styles: StyleVariant[];
  structures: StructureVariant[];
};
