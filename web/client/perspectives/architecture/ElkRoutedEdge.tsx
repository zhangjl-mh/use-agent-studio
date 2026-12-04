import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";

export interface ElkPoint {
  x: number;
  y: number;
}

export interface ElkEdgeData extends Record<string, unknown> {
  elkPoints?: ElkPoint[];
  elkLabelCenter?: ElkPoint;
}

export type StudioRoutedEdge = Edge<ElkEdgeData>;

function buildRoundedOrthogonalPath(rawPoints: ElkPoint[], radius = 10): string {
  // Remove nearly identical consecutive points
  const pts: ElkPoint[] = [];
  for (const p of rawPoints) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
      pts.push(p);
    }
  }
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  const parts: string[] = [`M ${pts[0].x} ${pts[0].y}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      parts.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const inX = curr.x - (v1x / len1) * r;
    const inY = curr.y - (v1y / len1) * r;
    const outX = curr.x + (v2x / len2) * r;
    const outY = curr.y + (v2y / len2) * r;

    parts.push(`L ${inX} ${inY} Q ${curr.x} ${curr.y} ${outX} ${outY}`);
  }
  const last = pts[pts.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
}

function longestSegmentMidpoint(pts: ElkPoint[]): ElkPoint {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];
  let bestLen = -1;
  let bestMid: ElkPoint = {
    x: (pts[0].x + pts[pts.length - 1].x) / 2,
    y: (pts[0].y + pts[pts.length - 1].y) / 2,
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      bestMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return bestMid;
}

export function ElkRoutedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  label,
  data,
}: EdgeProps<StudioRoutedEdge>) {
  const elkPoints = data?.elkPoints;
  const hasElkRoute = Array.isArray(elkPoints) && elkPoints.length >= 2;

  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (hasElkRoute) {
    edgePath = buildRoundedOrthogonalPath(elkPoints, 10);
    const labelCenter = data?.elkLabelCenter ?? longestSegmentMidpoint(elkPoints);
    labelX = labelCenter.x;
    labelY = labelCenter.y;
  } else {
    const [fallbackPath, fbX, fbY] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 10,
    });
    edgePath = fallbackPath;
    labelX = fbX;
    labelY = fbY;
  }

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={style} />
      {label ? (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "none",
              opacity: typeof style?.opacity === "number" ? style.opacity : 1,
              transition: "opacity 160ms ease",
            }}
            className="nodrag nopan rounded-md border border-border/80 bg-card/95 px-2 py-0.5 text-[11px] font-semibold text-foreground shadow-2xs whitespace-nowrap"
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
