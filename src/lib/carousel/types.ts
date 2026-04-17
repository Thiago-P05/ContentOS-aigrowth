export type SlideType = "hero" | "problem" | "solution" | "step" | "insight" | "proof" | "cta";

export type FontStyle = "modern" | "editorial" | "bold" | "rounded";

export interface CarouselSlide {
  index: number;
  type: SlideType;
  tagLabel: string;
  heading: string;
  body: string;
  darkBackground: boolean;
}

export interface CarouselDesign {
  brandColor: string;
  fontStyle: FontStyle;
  brandName: string;
  handle: string;
}

export interface CarouselStructure {
  topic: string;
  design: CarouselDesign;
  slides: CarouselSlide[];
}
