package jp.co.tsubame.taxi;

import android.graphics.Bitmap;
import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.android.OpenCVLoader;
import org.opencv.android.Utils;
import org.opencv.core.Core;
import org.opencv.core.Mat;
import org.opencv.core.MatOfPoint;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.MatOfInt;
import org.opencv.core.MatOfDouble;
import org.opencv.core.Point;
import org.opencv.core.Size;
import org.opencv.imgproc.Imgproc;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Conservative on-device page quadrilateral detection and perspective rectification. */
final class OpenCvPageRectifier {
  static final class Result {
    final Bitmap bitmap;
    final JSONObject evidence;
    Result(Bitmap bitmap, JSONObject evidence) { this.bitmap=bitmap; this.evidence=evidence; }
  }
  private OpenCvPageRectifier() {}

  static Result rectify(Bitmap source) throws Exception {
    if(source==null)throw new IllegalArgumentException("bitmap is null");
    if(!OpenCVLoader.initLocal())throw new IllegalStateException("OpenCV native library could not be loaded");
    Mat rgba=new Mat(),gray=new Mat(),blur=new Mat(),edges=new Mat(),transform=null,warped=null;
    try{
      Utils.bitmapToMat(source,rgba);
      Imgproc.cvtColor(rgba,gray,Imgproc.COLOR_RGBA2GRAY);
      Imgproc.GaussianBlur(gray,blur,new Size(5,5),0);
      Imgproc.Canny(blur,edges,35,110);
      final double imageArea=(double)gray.cols()*gray.rows();
      Point[] best=null; double bestScore=0;
      // Page edges can be continuous on one photo and broken by shadows on another.
      // Try several local closing strengths, then choose the strongest valid full-page quad.
      for(int kernelSize:new int[]{5,11,21}){
        Mat closed=new Mat(),hierarchy=new Mat();
        Mat kernel=Imgproc.getStructuringElement(Imgproc.MORPH_RECT,new Size(kernelSize,kernelSize));
        List<MatOfPoint> contours=new ArrayList<>();
        try{
          Imgproc.morphologyEx(edges,closed,Imgproc.MORPH_CLOSE,kernel);
          Imgproc.findContours(closed,contours,hierarchy,Imgproc.RETR_LIST,Imgproc.CHAIN_APPROX_SIMPLE);
          for(MatOfPoint contour:contours){
            double area=Math.abs(Imgproc.contourArea(contour));
            if(area<imageArea*.16||area>imageArea*.985)continue;
            MatOfInt hullIndices=new MatOfInt();
            try{
              Imgproc.convexHull(contour,hullIndices);
              int[] indexes=hullIndices.toArray();
              Point[] contourPoints=contour.toArray();
              Point[] hullPoints=new Point[indexes.length];
              for(int n=0;n<indexes.length;n++)hullPoints[n]=contourPoints[indexes[n]];
              MatOfPoint2f curve=new MatOfPoint2f(hullPoints);
              MatOfPoint2f approx=new MatOfPoint2f();
              try{
                double perimeter=Imgproc.arcLength(curve,true);
                Imgproc.approxPolyDP(curve,approx,Math.max(2,perimeter*.018),true);
                Point[] points=approx.toArray();
                if(points.length!=4)continue;
                MatOfPoint polygon=new MatOfPoint(points);
                boolean convex;
                try{convex=Imgproc.isContourConvex(polygon);}finally{polygon.release();}
                if(!convex)continue;
                Point[] ordered=orderCorners(points);
                if(ordered==null)continue;
                if(!valid(ordered,gray.cols(),gray.rows()))continue;
                double edgeContinuity=edgeContinuityScore(edges,ordered);
                double shape=rectangularity(ordered);
                double score=area*(.65d*shape+.35d*edgeContinuity);
                if(score>bestScore){bestScore=score;best=ordered;}
              }finally{curve.release();approx.release();}
            }finally{hullIndices.release();}
          }
        }finally{
          closed.release();hierarchy.release();kernel.release();
          for(MatOfPoint contour:contours)contour.release();
        }
      }
      if(best==null)return null;
      double top=distance(best[0],best[1]),bottom=distance(best[3],best[2]);
      double left=distance(best[0],best[3]),right=distance(best[1],best[2]);
      int outW=(int)Math.round(Math.max(top,bottom));
      int outH=(int)Math.round(Math.max(left,right));
      if(outW<300||outH<300)return null;
      double scale=Math.min(1d,2400d/Math.max(outW,outH));
      outW=Math.max(1,(int)Math.round(outW*scale));outH=Math.max(1,(int)Math.round(outH*scale));
      Point[] dst={new Point(0,0),new Point(outW-1,0),new Point(outW-1,outH-1),new Point(0,outH-1)};
      MatOfPoint2f srcPts=new MatOfPoint2f(best),dstPts=new MatOfPoint2f(dst);
      try{transform=Imgproc.getPerspectiveTransform(srcPts,dstPts);}
      finally{srcPts.release();dstPts.release();}
      warped=new Mat();
      Imgproc.warpPerspective(rgba,warped,transform,new Size(outW,outH),Imgproc.INTER_CUBIC,
          Core.BORDER_REPLICATE);
      Bitmap result=Bitmap.createBitmap(outW,outH,Bitmap.Config.ARGB_8888);
      Utils.matToBitmap(warped,result);
      Mat correctedGray=new Mat(); MatOfDouble mean=new MatOfDouble(),stddev=new MatOfDouble();
      double meanBrightness,contrast,illuminationUniformity;
      try{
        Imgproc.cvtColor(warped,correctedGray,Imgproc.COLOR_RGBA2GRAY);
        Core.meanStdDev(correctedGray,mean,stddev);
        meanBrightness=mean.get(0,0)[0];
        contrast=stddev.get(0,0)[0];
        illuminationUniformity=illuminationUniformity(correctedGray);
      }finally{correctedGray.release();mean.release();stddev.release();}
      double shapeScore=Math.min(1d,rectangularity(best));
      double areaRatio=Math.min(1d,(Math.abs(bestScore)/imageArea)/.45d);
      double edgeContinuity=edgeContinuityScore(edges,best);
      double brightnessScore=brightnessScore(meanBrightness);
      double contrastScore=contrastScore(contrast);
      double qualityScore=Math.max(0d,Math.min(1d,
          shapeScore*.35d+areaRatio*.10d+edgeContinuity*.25d+
          brightnessScore*.10d+contrastScore*.10d+illuminationUniformity*.10d));
      JSONObject evidence=new JSONObject();
      evidence.put("status","confirmed");
      evidence.put("qualityScore",qualityScore);
      evidence.put("rectangularity",shapeScore);
      evidence.put("edgeContinuity",edgeContinuity);
      evidence.put("meanBrightness",meanBrightness);
      evidence.put("contrast",contrast);
      evidence.put("brightnessScore",brightnessScore);
      evidence.put("contrastScore",contrastScore);
      evidence.put("illuminationUniformity",illuminationUniformity);
      evidence.put("confidence",qualityScore);
      evidence.put("sourceWidth",gray.cols());evidence.put("sourceHeight",gray.rows());
      evidence.put("outputWidth",outW);evidence.put("outputHeight",outH);
      JSONArray corners=new JSONArray();
      for(Point p:best)corners.put(new JSONObject().put("x",p.x/gray.cols()).put("y",p.y/gray.rows()));
      evidence.put("corners",corners);
      return new Result(result,evidence);
    }finally{
      rgba.release();gray.release();blur.release();edges.release();
      if(transform!=null)transform.release();if(warped!=null)warped.release();
    }
  }

  // Sort the four unique vertices around their centroid, then identify the short
  // opposite edges as the page's top/bottom edges. This avoids duplicate extrema
  // produced by x+y / x-y ordering near 45 degrees.
  static Point[] orderCorners(Point[] input){
    if(input==null||input.length!=4)return null;
    Point[] sorted=input.clone();
    double cx=0,cy=0;
    for(Point p:sorted){if(p==null||Double.isNaN(p.x)||Double.isInfinite(p.x)||Double.isNaN(p.y)||Double.isInfinite(p.y))return null;cx+=p.x/4d;cy+=p.y/4d;}
    for(int i=0;i<4;i++)for(int j=i+1;j<4;j++)if(distance(sorted[i],sorted[j])<1e-3)return null;
    final double centerX=cx,centerY=cy;
    Arrays.sort(sorted,(a,b)->Double.compare(
        Math.atan2(a.y-centerY,a.x-centerX),Math.atan2(b.y-centerY,b.x-centerX)));
    if(!isConvexCyclic(sorted))return null;
    double e01=distance(sorted[0],sorted[1]),e12=distance(sorted[1],sorted[2]);
    double e23=distance(sorted[2],sorted[3]),e30=distance(sorted[3],sorted[0]);
    boolean pairAIsShort=(e01+e23)<=(e12+e30);
    Point[] pairA=pairAIsShort
        ?new Point[]{sorted[0],sorted[1]}:new Point[]{sorted[1],sorted[2]};
    Point[] pairB=pairAIsShort
        ?new Point[]{sorted[2],sorted[3]}:new Point[]{sorted[3],sorted[0]};
    double midAY=(pairA[0].y+pairA[1].y)*.5;
    double midBY=(pairB[0].y+pairB[1].y)*.5;
    double edgeScale=Math.max(distance(pairA[0],pairA[1]),distance(pairB[0],pairB[1]));
    if(Math.abs(midAY-midBY)<Math.max(1d,edgeScale*.005))return null;
    Point[] top=midAY<midBY?pairA:pairB;
    Point[] bottom=midAY<midBY?pairB:pairA;
    if(Math.abs(top[0].x-top[1].x)<Math.max(1d,distance(top[0],top[1])*.02)
        ||Math.abs(bottom[0].x-bottom[1].x)<Math.max(1d,distance(bottom[0],bottom[1])*.02))return null;
    Point topLeft=top[0].x<top[1].x?top[0]:top[1];
    Point topRight=top[0].x<top[1].x?top[1]:top[0];
    Point bottomLeft=bottom[0].x<bottom[1].x?bottom[0]:bottom[1];
    Point bottomRight=bottom[0].x<bottom[1].x?bottom[1]:bottom[0];
    Point[] ordered={topLeft,topRight,bottomRight,bottomLeft};
    return isConvexCyclic(ordered)?ordered:null;
  }
  private static boolean isConvexCyclic(Point[] p){
    if(p==null||p.length!=4)return false;
    for(int i=0;i<4;i++)for(int j=i+1;j<4;j++)if(distance(p[i],p[j])<1e-3)return false;
    double sign=0;
    for(int i=0;i<4;i++){
      Point a=p[i],b=p[(i+1)%4],c=p[(i+2)%4];
      double cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
      if(Math.abs(cross)<1e-3)return false;
      if(sign==0)sign=Math.signum(cross);
      else if(sign*cross<=0)return false;
    }
    return true;
  }
  private static int indexOf(double[] values,boolean min){
    int at=0;for(int i=1;i<values.length;i++)if(min?values[i]<values[at]:values[i]>values[at])at=i;return at;
  }
  private static boolean valid(Point[] p,int w,int h){
    if(!isConvexCyclic(p))return false;
    double minEdge=Math.min(w,h)*.12;
    for(int i=0;i<4;i++){
      Point a=p[i],b=p[(i+1)%4];
      if(a.x<0||a.y<0||a.x>w-1||a.y>h-1||distance(a,b)<minEdge)return false;
    }
    double top=distance(p[0],p[1]),bottom=distance(p[3],p[2]);
    double left=distance(p[0],p[3]),right=distance(p[1],p[2]);
    double ratio=Math.max(top,bottom)/Math.max(1,Math.min(top,bottom));
    double sideRatio=Math.max(left,right)/Math.max(1,Math.min(left,right));
    return ratio<2.8&&sideRatio<2.8;
  }
  static double edgeContinuityScore(Mat edges,Point[] corners){
    if(edges==null||edges.empty()||corners==null||corners.length!=4)return 0d;
    int samplesPerEdge=40,total=samplesPerEdge*4;
    boolean[] hits=new boolean[total];
    int width=edges.cols(),height=edges.rows();
    for(int edge=0;edge<4;edge++){
      Point a=corners[edge],b=corners[(edge+1)%4];
      for(int i=0;i<samplesPerEdge;i++){
        double t=(i+.5d)/samplesPerEdge;
        int x=(int)Math.round(a.x+(b.x-a.x)*t);
        int y=(int)Math.round(a.y+(b.y-a.y)*t);
        boolean hit=false;
        for(int dy=-12;dy<=12&&!hit;dy++)for(int dx=-12;dx<=12;dx++){
          int px=x+dx,py=y+dy;
          if(px>=0&&py>=0&&px<width&&py<height&&edges.get(py,px)[0]>0){hit=true;break;}
        }
        hits[edge*samplesPerEdge+i]=hit;
      }
    }
    return edgeContinuityScoreFromSamples(hits);
  }
  static double edgeContinuityScoreFromSamples(boolean[] hits){
    if(hits==null||hits.length==0)return 0d;
    int found=0;
    for(boolean hit:hits)if(hit)found++;
    return (double)found/hits.length;
  }
  static double brightnessScore(double mean){
    if(Double.isNaN(mean)||Double.isInfinite(mean))return 0d;
    return Math.max(0d,Math.min(1d,1d-Math.abs(mean-180d)/180d));
  }
  static double illuminationUniformity(Mat gray){
    if(gray==null||gray.empty())return 0d;
    double[] tileMeans=new double[16];
    int rows=gray.rows(),cols=gray.cols(),index=0;
    for(int row=0;row<4;row++)for(int col=0;col<4;col++){
      int y0=row*rows/4,y1=Math.max(y0+1,(row+1)*rows/4);
      int x0=col*cols/4,x1=Math.max(x0+1,(col+1)*cols/4);
      Mat tile=gray.submat(y0,Math.min(rows,y1),x0,Math.min(cols,x1));
      try{tileMeans[index++]=Core.mean(tile).val[0];}finally{tile.release();}
    }
    return illuminationUniformityFromTileMeans(tileMeans);
  }
  static double illuminationUniformityFromTileMeans(double[] tileMeans){
    if(tileMeans==null||tileMeans.length==0)return 0d;
    double min=Double.POSITIVE_INFINITY,max=Double.NEGATIVE_INFINITY;
    for(double value:tileMeans){
      if(Double.isNaN(value)||Double.isInfinite(value))return 0d;
      min=Math.min(min,value);max=Math.max(max,value);
    }
    return Math.max(0d,Math.min(1d,1d-(max-min)/100d));
  }
  static double contrastScore(double deviation){
    if(Double.isNaN(deviation)||Double.isInfinite(deviation))return 0d;
    return Math.max(0d,Math.min(1d,deviation/48d));
  }
  private static double rectangularity(Point[] p){
    double area=Math.abs((p[0].x*p[1].y-p[1].x*p[0].y)+(p[1].x*p[2].y-p[2].x*p[1].y)
      +(p[2].x*p[3].y-p[3].x*p[2].y)+(p[3].x*p[0].y-p[0].x*p[3].y))*.5;
    double perimeter=distance(p[0],p[1])+distance(p[1],p[2])+distance(p[2],p[3])+distance(p[3],p[0]);
    double ideal=perimeter*perimeter/16d;
    return ideal<=0?0:Math.min(1d,area/ideal);
  }
  private static double distance(Point a,Point b){return Math.hypot(a.x-b.x,a.y-b.y);}
}
