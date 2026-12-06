declare module "d3-geo" {
  export function geoOrthographic(): GeoProjection;
  export function geoPath(projection?: GeoProjection, context?: CanvasRenderingContext2D): GeoPath;
  export function geoContains(feature: unknown, point: [number, number]): boolean;
  export function geoGraticule(): GeoGraticule;
  export function geoCentroid(feature: unknown): [number, number];
  export function geoDistance(a: [number, number], b: [number, number]): number;

  export interface GeoProjection {
    (point: [number, number]): [number, number] | null;
    invert(point: [number, number]): [number, number] | null | undefined;
    rotate(): [number, number, number];
    rotate(rotation: [number, number] | [number, number, number]): this;
    scale(): number;
    scale(scale: number): this;
    translate(): [number, number];
    translate(point: [number, number]): this;
    clipAngle(angle: number): this;
    precision(precision: number): this;
  }

  export interface GeoPath {
    (object: unknown): void;
  }

  export interface GeoGraticule {
    (): unknown;
    step(step: [number, number]): this;
  }
}
