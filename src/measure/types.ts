export type Sex = 'M' | 'F';
export type View = 'front' | 'side' | 'back';
export interface Point { x: number; y: number }
export type Quad = [Point, Point, Point, Point]; // TL, TR, BR, BL
export interface Mask { width: number; height: number; data: Uint8Array } // 1 = pessoa
export interface Landmark { x: number; y: number; visibility: number } // em pixels
export type Landmarks = Landmark[]; // 33 índices MediaPipe Pose
export interface Setup { cameraToWallCm: number; heelsToWallCm: number; bodyOffsetCm: number }
export interface Levels { neckY: number; waistY: number; hipY: number }
export type QcFlag =
  | 'no_person' | 'a4_missing' | 'a4_size' | 'height' | 'tilt_pose'
  | 'arms_touching' | 'side_rotated' | 'phone_tilt' | 'mask_irregular' | 'exif_changed';

export const DEFAULT_SETUP: Setup = { cameraToWallCm: 267.3, heelsToWallCm: 29.7, bodyOffsetCm: 10 };
export const A4_LONG_CM = 29.7;
export const A4_SHORT_CM = 21.0;
