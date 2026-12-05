type SpatialPoint = readonly [number, number, number];

export type SpatialViewSample = {
  readonly sceneId: string;
  readonly viewId: string;
  readonly localFrame: number;
  readonly verticalFovDegrees: number;
  readonly camera: { readonly eye: SpatialPoint; readonly lookAt: SpatialPoint };
  readonly targetAnchorId?: string;
  readonly targetObjectId?: string;
};

export type SpatialColorSample = {
  readonly view: SpatialViewSample;
  /** Borrowed from the host for this frame. The host closes it. */
  readonly image: ImageBitmap;
};

type SpatialPixel = { readonly x: number; readonly y: number; readonly visible: boolean };

export type SpatialTransitionAnchor = {
  readonly id: string;
  readonly objectId: string;
  readonly position: SpatialPoint;
  readonly headingDegrees: number;
  readonly origin: SpatialPixel | null;
  readonly directionPoint: SpatialPixel | null;
  readonly facing?: boolean;
  readonly corners?: readonly { readonly world: SpatialPoint; readonly pixel: SpatialPixel | null }[];
};

/** Capture the exact inputs supplied by the host at the requested work frame. */
export type SpatialTransitionFrame = {
  readonly frame: number;
  readonly progress: number;
  readonly outgoing: SpatialColorSample;
  readonly incoming: SpatialColorSample;
  readonly anchor: SpatialTransitionAnchor;
  /** The host copies the matching output synchronously. Its author retains ownership. */
  readonly present: (image: ImageBitmap) => void;
};

export type SpatialEffectFrame = {
  readonly frame: number;
  /** View slots use the names declared by this entry. */
  readonly views: Readonly<Partial<Record<string, SpatialColorSample>>>;
  /** The host copies the matching output synchronously. Its author retains ownership. */
  readonly present: (image: ImageBitmap) => void;
};
