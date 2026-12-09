package jp.co.tsubame.taxi;

import android.graphics.Bitmap;
import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.android.OpenCVLoader;
import org.opencv.android.Utils;
import org.opencv.core.Core;
import org.opencv.core.Mat;
import org.opencv.core.MatOfPoint;
import org.opencv.core.Rect;
import org.opencv.core.Size;
import org.opencv.imgproc.Imgproc;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Local document-structure analysis. No network access and no text recognition. */
final class OpenCvDocumentAnalyzer {
  private OpenCvDocumentAnalyzer() {}

  static JSONObject analyze(Bitmap bitmap) throws Exception {
    if(bitmap==null)throw new IllegalArgumentException("bitmap is null");
    if(!OpenCVLoader.initLocal())throw new IllegalStateException("OpenCV native library could not be loaded");

    Mat rgba=new Mat(),gray=new Mat(),binary=new Mat(),inverted=new Mat();
    Mat horizontal=new Mat(),vertical=new Mat(),horizontalKernel=null,verticalKernel=null;
    Mat hierarchy=new Mat();
    List<MatOfPoint> contours=new ArrayList<>();
    try {
      Utils.bitmapToMat(bitmap,rgba);
      Imgproc.cvtColor(rgba,gray,Imgproc.COLOR_RGBA2GRAY);
      Imgproc.GaussianBlur(gray,gray,new Size(3,3),0);
      Imgproc.adaptiveThreshold(gray,binary,255,Imgproc.ADAPTIVE_THRESH_MEAN_C,
          Imgproc.THRESH_BINARY,31,15);
      Core.bitwise_not(binary,inverted);

      int width=gray.cols(),height=gray.rows();
      horizontalKernel=Imgproc.getStructuringElement(Imgproc.MORPH_RECT,
          new Size(Math.max(12,width/28),1));
      verticalKernel=Imgproc.getStructuringElement(Imgproc.MORPH_RECT,
          new Size(1,Math.max(12,height/28)));
      Imgproc.morphologyEx(inverted,horizontal,Imgproc.MORPH_OPEN,horizontalKernel);
      Imgproc.morphologyEx(inverted,vertical,Imgproc.MORPH_OPEN,verticalKernel);

      JSONArray hLines=collectLines(horizontal,true,width,height);
      JSONArray vLines=collectLines(vertical,false,width,height);

      Imgproc.findContours(inverted,contours,hierarchy,Imgproc.RETR_EXTERNAL,Imgproc.CHAIN_APPROX_SIMPLE);
      double largestArea=0;
      Rect largestRect=null;
      for(MatOfPoint contour:contours){
        double area=Imgproc.contourArea(contour);
        if(area>largestArea){largestArea=area;largestRect=Imgproc.boundingRect(contour);}
      }

      JSONObject out=new JSONObject();
      out.put("available",true);
      out.put("engine","OpenCV");
      out.put("imageWidth",width);
      out.put("imageHeight",height);
      out.put("horizontalLines",hLines);
      out.put("verticalLines",vLines);
      if(largestRect!=null && largestArea>width*(double)height*0.08){
        out.put("largestRegion",new JSONObject()
          .put("x",largestRect.x/(double)width)
          .put("y",largestRect.y/(double)height)
          .put("width",largestRect.width/(double)width)
          .put("height",largestRect.height/(double)height)
          .put("areaRatio",largestArea/(width*(double)height)));
      }else out.put("largestRegion",JSONObject.NULL);
      out.put("horizontalLineCount",hLines.length());
      out.put("verticalLineCount",vLines.length());
      return out;
    } finally {
      for(MatOfPoint contour:contours)contour.release();
      rgba.release();gray.release();binary.release();inverted.release();
      horizontal.release();vertical.release();hierarchy.release();
      if(horizontalKernel!=null)horizontalKernel.release();
      if(verticalKernel!=null)verticalKernel.release();
    }
  }

  private static JSONArray collectLines(Mat mask,boolean horizontal,int width,int height) throws org.json.JSONException {
    Mat work=mask.clone(),hierarchy=new Mat();
    List<MatOfPoint> contours=new ArrayList<>();
    List<Double> centers=new ArrayList<>();
    try{
      Imgproc.findContours(work,contours,hierarchy,Imgproc.RETR_EXTERNAL,Imgproc.CHAIN_APPROX_SIMPLE);
      int minLength=horizontal?Math.max(30,width/7):Math.max(30,height/8);
      for(MatOfPoint contour:contours){
        Rect r=Imgproc.boundingRect(contour);
        int length=horizontal?r.width:r.height;
        int thickness=horizontal?r.height:r.width;
        if(length>=minLength && thickness<=Math.max(18,(int)(length*0.12))){
          double center=horizontal?(r.y+r.height/2.0)/height:(r.x+r.width/2.0)/width;
          centers.add(Math.max(0,Math.min(1,center)));
        }
      }
      Collections.sort(centers);
      JSONArray result=new JSONArray();
      double last=-1;
      for(double center:centers){
        if(last<0 || Math.abs(center-last)>0.003){
          result.put(center);
          last=center;
        }
      }
      return result;
    }finally{
      for(MatOfPoint contour:contours)contour.release();
      work.release();hierarchy.release();
    }
  }
}
