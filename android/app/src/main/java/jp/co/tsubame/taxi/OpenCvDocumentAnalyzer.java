package jp.co.tsubame.taxi;

import android.graphics.Bitmap;
import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.android.OpenCVLoader;
import org.opencv.android.Utils;
import org.opencv.core.Core;
import org.opencv.core.Mat;
import org.opencv.core.Size;
import org.opencv.imgproc.Imgproc;
import java.util.ArrayList;
import java.util.List;

/** Local document grid analysis. No network access and no text recognition. */
final class OpenCvDocumentAnalyzer {
  private OpenCvDocumentAnalyzer() {}

  static JSONObject analyze(Bitmap bitmap) throws Exception {
    if (bitmap == null) throw new IllegalArgumentException("bitmap is null");
    if (!OpenCVLoader.initLocal()) throw new IllegalStateException("OpenCV native library could not be loaded");

    Mat rgba = new Mat(), gray = new Mat(), binary = new Mat();
    Mat horizontal = new Mat(), vertical = new Mat();
    Mat horizontalKernel = null, verticalKernel = null;
    try {
      Utils.bitmapToMat(bitmap, rgba);
      Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY);
      Imgproc.GaussianBlur(gray, gray, new Size(3, 3), 0);
      Imgproc.adaptiveThreshold(gray, binary, 255, Imgproc.ADAPTIVE_THRESH_MEAN_C,
          Imgproc.THRESH_BINARY_INV, 41, 12);

      int width = gray.cols(), height = gray.rows();
      horizontalKernel = Imgproc.getStructuringElement(Imgproc.MORPH_RECT,
          new Size(Math.max(18, width / 28), 1));
      verticalKernel = Imgproc.getStructuringElement(Imgproc.MORPH_RECT,
          new Size(1, Math.max(18, height / 28)));
      Imgproc.morphologyEx(binary, horizontal, Imgproc.MORPH_OPEN, horizontalKernel);
      Imgproc.morphologyEx(binary, vertical, Imgproc.MORPH_OPEN, verticalKernel);

      // Keep the conservative grid lines used by existing document parsing.
      JSONArray rows = collectProjectionLines(horizontal, true, width, height, 0.18, 3);
      JSONArray columns = collectProjectionLines(vertical, false, width, height, 0.12, 4);
      // Handwritten sheets need weaker horizontal-line detection: their 35-row grid
      // is thin and interrupted by pen strokes. Keep this separate from compatibility fields.
      JSONArray handwrittenGrid = collectProjectionLines(horizontal, true, width, height, 0.05, 2);

      JSONObject out = new JSONObject();
      out.put("available", true);
      out.put("engine", "OpenCV");
      out.put("imageWidth", width);
      out.put("imageHeight", height);
      out.put("horizontalLines", rows);
      out.put("verticalLines", columns);
      out.put("rowBoundaries", rows);
      out.put("handwrittenGridBoundaries", handwrittenGrid);
      out.put("handwrittenGridBoundaryCount", handwrittenGrid.length());
      out.put("columnBoundaries", columns);
      out.put("horizontalLineCount", rows.length());
      out.put("verticalLineCount", columns.length());
      out.put("gridRowCount", Math.max(0, rows.length() - 1));
      out.put("gridColumnCount", Math.max(0, columns.length() - 1));

      if (rows.length() >= 2 && columns.length() >= 2) {
        double top = rows.getDouble(0), bottom = rows.getDouble(rows.length() - 1);
        double left = columns.getDouble(0), right = columns.getDouble(columns.length() - 1);
        out.put("tableRegion", new JSONObject()
            .put("x", left).put("y", top)
            .put("width", Math.max(0, right - left))
            .put("height", Math.max(0, bottom - top)));
      } else {
        out.put("tableRegion", JSONObject.NULL);
      }
      // Kept as a compatibility field; unlike the previous contour heuristic it is now
      // derived from the detected grid and is not used as the table detector.
      out.put("largestRegion", out.opt("tableRegion"));
      return out;
    } finally {
      rgba.release();
      gray.release();
      binary.release();
      horizontal.release();
      vertical.release();
      if (horizontalKernel != null) horizontalKernel.release();
      if (verticalKernel != null) verticalKernel.release();
    }
  }

  private static JSONArray collectProjectionLines(Mat mask, boolean horizontal,
      int width, int height, double thresholdRatio, int mergeGap) throws Exception {
    int length = horizontal ? height : width;
    int crossLength = horizontal ? width : height;
    List<Integer> centers = new ArrayList<>();
    int runStart = -1, runEnd = -1;
    for (int position = 0; position < length; position++) {
      Mat slice = horizontal ? mask.row(position) : mask.col(position);
      int ink;
      try {
        ink = Core.countNonZero(slice);
      } finally {
        slice.release();
      }
      boolean linePixel = ink >= crossLength * thresholdRatio;
      if (linePixel) {
        if (runStart < 0) runStart = position;
        runEnd = position;
      } else if (runStart >= 0 && position - runEnd > mergeGap) {
        centers.add((runStart + runEnd) / 2);
        runStart = -1;
        runEnd = -1;
      }
    }
    if (runStart >= 0) centers.add((runStart + runEnd) / 2);

    JSONArray result = new JSONArray();
    for (Integer center : centers) {
      result.put(center / (double) length);
    }
    return result;
  }
}
