import type { DailyLearningFigure } from "../../packages/shared/src/daily-learning";
export function isAssetKey(value: unknown): value is string;
export function readLearningAsset(runtimeDir: string, key: string): Promise<{ bytes: Buffer; contentType: string }>;
export function readLearningMedia(runtimeDir: string, id: string): Promise<DailyLearningFigure[]>;
export function saveLearningAsset(runtimeDir: string, bytes: Buffer): Promise<string>;
export function saveLearningMedia(runtimeDir: string, id: string, figures: DailyLearningFigure[]): Promise<unknown>;
