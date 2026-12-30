#!/usr/bin/env python3
"""Synthetic end-to-end OpenCV page detection and perspective warp regression."""
import math
from pathlib import Path
import cv2
import numpy as np

JAVA = Path("android/app/src/main/java/jp/co/tsubame/taxi/OpenCvPageRectifier.java").read_text(encoding="utf-8")
for marker in ("Imgproc.findContours", "Imgproc.convexHull", "Imgproc.approxPolyDP",
               "Imgproc.getPerspectiveTransform", "Imgproc.warpPerspective", "orderCorners"):
    if marker not in JAVA:
        raise SystemExit(f"Android OpenCV implementation missing {marker}")

def distance(a, b):
    return float(np.linalg.norm(np.asarray(a, dtype=np.float64) - np.asarray(b, dtype=np.float64)))

def order_corners(points):
    pts = np.asarray(points, dtype=np.float64).reshape(4, 2)
    if len({(round(float(p[0]), 6), round(float(p[1]), 6)) for p in pts}) != 4:
        return None
    center = pts.mean(axis=0)
    order = np.argsort(np.arctan2(pts[:, 1] - center[1], pts[:, 0] - center[0]))
    pts = pts[order]
    crosses = []
    for i in range(4):
        a, b, c = pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]
        crosses.append(float((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])))
    if min(abs(v) for v in crosses) < 1e-3 or not (all(v > 0 for v in crosses) or all(v < 0 for v in crosses)):
        return None
    edges = [distance(pts[i], pts[(i + 1) % 4]) for i in range(4)]
    pair_a_short = edges[0] + edges[2] <= edges[1] + edges[3]
    pair_a = [pts[0], pts[1]] if pair_a_short else [pts[1], pts[2]]
    pair_b = [pts[2], pts[3]] if pair_a_short else [pts[3], pts[0]]
    mid_a = (pair_a[0][1] + pair_a[1][1]) / 2
    mid_b = (pair_b[0][1] + pair_b[1][1]) / 2
    edge_scale = max(distance(*pair_a), distance(*pair_b))
    if abs(mid_a - mid_b) < max(1.0, edge_scale * .005):
        return None
    top, bottom = (pair_a, pair_b) if mid_a < mid_b else (pair_b, pair_a)
    if abs(top[0][0] - top[1][0]) < max(1.0, distance(*top) * .02):
        return None
    if abs(bottom[0][0] - bottom[1][0]) < max(1.0, distance(*bottom) * .02):
        return None
    tl, tr = sorted(top, key=lambda p: p[0])
    bl, br = sorted(bottom, key=lambda p: p[0])
    result = np.asarray([tl, tr, br, bl], dtype=np.float32)
    # Final order must remain convex and non-crossing.
    final_cross = []
    for i in range(4):
        a, b, c = result[i], result[(i + 1) % 4], result[(i + 2) % 4]
        final_cross.append(float((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])))
    if not (all(v > 0 for v in final_cross) or all(v < 0 for v in final_cross)):
        return None
    return result

def synthetic_page(angle):
    image = np.full((1500, 1500, 3), 48, dtype=np.uint8)
    radians = math.radians(angle)
    rotation = np.asarray([[math.cos(radians), -math.sin(radians)],
                           [math.sin(radians), math.cos(radians)]], dtype=np.float64)
    local = np.asarray([[-300, -475], [300, -475], [300, 475], [-300, 475]], dtype=np.float64)
    corners = (local @ rotation.T + np.asarray([750, 750])).astype(np.int32)
    cv2.fillConvexPoly(image, corners, (255, 255, 255), lineType=cv2.LINE_AA)
    cv2.polylines(image, [corners], True, (0, 0, 0), 16, lineType=cv2.LINE_AA)
    return image, corners.astype(np.float32)

def rectify(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blur, 35, 110)
    image_area = float(gray.shape[0] * gray.shape[1])
    best = None
    best_score = 0.0
    for kernel_size in (5, 11, 21):
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kernel_size, kernel_size))
        closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel)
        contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            area = abs(cv2.contourArea(contour))
            if area < image_area * .16 or area > image_area * .985:
                continue
            hull = cv2.convexHull(contour)
            perimeter = cv2.arcLength(hull, True)
            approx = cv2.approxPolyDP(hull, max(2, perimeter * .018), True)
            if len(approx) != 4 or not cv2.isContourConvex(approx):
                continue
            ordered = order_corners(approx.reshape(4, 2))
            if ordered is None:
                continue
            top = distance(ordered[0], ordered[1])
            bottom = distance(ordered[3], ordered[2])
            left = distance(ordered[0], ordered[3])
            right = distance(ordered[1], ordered[2])
            if max(top, bottom) / max(1, min(top, bottom)) >= 2.8:
                continue
            if max(left, right) / max(1, min(left, right)) >= 2.8:
                continue
            polygon_area = abs(cv2.contourArea(ordered))
            perimeter4 = top + right + bottom + left
            rectangularity = min(1.0, polygon_area / max(1.0, perimeter4 * perimeter4 / 16.0))
            score = area * rectangularity
            if score > best_score:
                best_score, best = score, ordered
    if best is None:
        return None
    width = int(round(max(distance(best[0], best[1]), distance(best[3], best[2]))))
    height = int(round(max(distance(best[0], best[3]), distance(best[1], best[2]))))
    if width < 300 or height < 300:
        return None
    scale = min(1.0, 2400.0 / max(width, height))
    width, height = max(1, round(width * scale)), max(1, round(height * scale))
    destination = np.asarray([[0, 0], [width - 1, 0],
                              [width - 1, height - 1], [0, height - 1]], dtype=np.float32)
    transform = cv2.getPerspectiveTransform(best, destination)
    warped = cv2.warpPerspective(image, transform, (width, height),
                                 flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return best, warped

for angle in (-46, -45, -44, 0, 44, 45, 46, 50, 60):
    image, expected = synthetic_page(angle)
    result = rectify(image)
    if result is None:
        raise SystemExit(f"OpenCV failed to rectify synthetic {angle}-degree page")
    observed, warped = result
    expected_ordered = order_corners(expected)
    if expected_ordered is None:
        raise SystemExit(f"synthetic expected corners were not orderable at {angle} degrees")
    error = np.linalg.norm(observed - expected_ordered, axis=1)
    if float(error.max()) > 45.0:
        raise SystemExit(f"corner error too high at {angle} degrees: {error.tolist()}")
    if not (warped.shape[1] < warped.shape[0]):
        raise SystemExit(f"page orientation/shape incorrect at {angle} degrees: {warped.shape}")
    if min(warped.shape[:2]) < 300:
        raise SystemExit(f"rectified image unexpectedly small at {angle} degrees")
    print(f"OpenCV synthetic rectification {angle:>3}° passed; max corner error={error.max():.1f}px; output={warped.shape[1]}x{warped.shape[0]}")

assert order_corners([[100, 100], [900, 120], [500, 600], [150, 1280]]) is None
assert order_corners([[100, 100], [900, 120], [850, 1300], [100, 100]]) is None
print("OpenCV synthetic page detection, four-corner ordering, and perspective warp passed")
