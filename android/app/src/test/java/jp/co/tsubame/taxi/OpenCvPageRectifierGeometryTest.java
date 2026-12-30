package jp.co.tsubame.taxi;

import org.junit.Test;
import org.opencv.core.Point;
import org.opencv.core.CvType;
import org.opencv.core.Mat;
import org.opencv.core.Scalar;
import org.opencv.imgproc.Imgproc;
import static org.junit.Assert.*;

public class OpenCvPageRectifierGeometryTest {
  private static Point rotate(double x,double y,double degrees) {
    double radians=Math.toRadians(degrees),cos=Math.cos(radians),sin=Math.sin(radians);
    return new Point(750+x*cos-y*sin,750+x*sin+y*cos);
  }

  @Test public void cornerOrderingRemainsUniqueAroundFortyFiveDegrees() {
    double[] angles={-60,-50,-46,-45,-44,-40,0,40,44,45,46,50,60,75};
    for(double angle:angles) {
      Point[] source={rotate(-300,-475,angle),rotate(300,-475,angle),
          rotate(300,475,angle),rotate(-300,475,angle)};
      Point[] ordered=OpenCvPageRectifier.orderCorners(source);
      assertNotNull("corner order rejected at "+angle+" degrees",ordered);
      for(int i=0;i<4;i++)for(int j=i+1;j<4;j++)
        assertTrue("duplicate corner at "+angle+" degrees",
            Math.hypot(ordered[i].x-ordered[j].x,ordered[i].y-ordered[j].y)>1d);
      assertTrue("top edge must run left-to-right at "+angle,ordered[0].x<ordered[1].x);
      assertTrue("top/bottom swapped at "+angle,
          (ordered[0].y+ordered[1].y)<(ordered[2].y+ordered[3].y));
    }
  }

  @Test public void brightnessAndContrastScoresReflectPoorCaptureConditions() {
    assertTrue(OpenCvPageRectifier.brightnessScore(180d)>OpenCvPageRectifier.brightnessScore(35d));
    assertTrue(OpenCvPageRectifier.brightnessScore(180d)>OpenCvPageRectifier.brightnessScore(250d));
    assertTrue(OpenCvPageRectifier.contrastScore(48d)>OpenCvPageRectifier.contrastScore(8d));
    assertEquals(0d,OpenCvPageRectifier.brightnessScore(Double.NaN),0d);
    assertEquals(0d,OpenCvPageRectifier.contrastScore(Double.NaN),0d);
  }

  @Test public void illuminationUniformityPenalizesCastShadow() {
    Mat even=new Mat(80,80,CvType.CV_8UC1,new Scalar(180));
    Mat shadow=new Mat(80,80,CvType.CV_8UC1,new Scalar(180));
    Mat darkHalf=shadow.submat(0,80,0,40);
    darkHalf.setTo(new Scalar(65));darkHalf.release();
    double evenScore=OpenCvPageRectifier.illuminationUniformity(even);
    double shadowScore=OpenCvPageRectifier.illuminationUniformity(shadow);
    even.release();shadow.release();
    assertTrue("cast shadow should reduce illumination uniformity",evenScore>shadowScore);
    assertEquals(1d,evenScore,0d);
  }

  @Test public void edgeContinuityPenalizesBrokenPageBoundaries() {
    Mat complete=Mat.zeros(120,100,CvType.CV_8UC1);
    Mat broken=Mat.zeros(120,100,CvType.CV_8UC1);
    Point[] corners={new Point(10,10),new Point(90,10),new Point(90,110),new Point(10,110)};
    for(int i=0;i<4;i++)Imgproc.line(complete,corners[i],corners[(i+1)%4],new Scalar(255),2);
    for(int i=0;i<4;i++)if(i!=1)Imgproc.line(broken,corners[i],corners[(i+1)%4],new Scalar(255),2);
    double full=OpenCvPageRectifier.edgeContinuityScore(complete,corners);
    double partial=OpenCvPageRectifier.edgeContinuityScore(broken,corners);
    complete.release();broken.release();
    assertTrue("complete boundary should score higher",full>partial);
    assertTrue(full>.90d);
    assertTrue(partial<.80d);
  }

  @Test public void duplicateAndCrossedCornersAreRejected() {
    Point a=new Point(100,100),b=new Point(900,120),inside=new Point(500,600),d=new Point(150,1280);
    assertNull(OpenCvPageRectifier.orderCorners(new Point[]{a,b,inside,d}));
    assertNull(OpenCvPageRectifier.orderCorners(new Point[]{a,b,d,a}));
  }
}
