import type { Board, Tile, Viewport } from './canvasV2';
export function parseCanvasV2(raw: unknown, opts: { allowList: readonly string[] }): Board | null;
export function connectCanvasV2(b: Board, from: string, to: string): Board;
export function autoLayoutCanvasV2(b: Board): Board;
export function fitCanvasV2(nodes: Tile[], width: number, height: number, pad?: number): Viewport;
export function zoomCanvasV2(v: Viewport, next: number, center: { x: number; y: number }): Viewport;
export function canvasV2Inputs(b: Board, id: string): Tile[];
export function removeCanvasV2Node(b: Board, id: string): Board;
export function addCanvasV2Node(
    b: Board,
    type: Tile['type'],
    input: Partial<Tile> & { allowList: readonly string[] },
): Board;
