export const photoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxPhotoBytes = 15 * 1024 * 1024;
export const maxPhotoBatch = 20;
export type PhotoType = typeof photoTypes[number];

export type AlbumPhoto = {
  id: string;
  caption?: string;
  uploader: string;
  createdAt: string;
  contentUrl: string;
  canDelete: boolean;
};
