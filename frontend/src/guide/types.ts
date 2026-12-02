export type GuideImage = {
  file: string;
  caption: string;
};

export type GuideTopic = {
  id: string;
  title: string;
  steps: string[];
  images: GuideImage[];
  note?: string;
};
