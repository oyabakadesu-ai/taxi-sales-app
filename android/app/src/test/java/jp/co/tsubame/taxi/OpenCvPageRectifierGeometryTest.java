package jp.co.tsubame.taxi;

import org.junit.Test;
import org.opencv.core.Point;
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
    double[] even=new double[16],shadow=new double[16];
    java.util.Arrays.fill(even,180d);
    java.util.Arrays.fill(shadow,180d);
    for(int i=0;i<8;i++)shadow[i]=65d;
    double evenScore=OpenCvPageRectifier.illuminationUniformityFromTileMeans(even);
    double shadowScore=OpenCvPageRectifier.illuminationUniformityFromTileMeans(shadow);
    assertTrue("cast shadow should reduce illumination uniformity",evenScore>shadowScore);
    assertEquals(1d,evenScore,0d);
  }

  @Test public void edgeContinuityPenalizesBrokenPageBoundaries() {
    boolean[] complete=new boolean[160],broken=new boolean[160];
    java.util.Arrays.fill(complete,true);
    java.util.Arrays.fill(broken,true);
    for(int i=40;i<80;i++)broken[i]=false;
    double full=OpenCvPageRectifier.edgeContinuityScoreFromSamples(complete);
    double partial=OpenCvPageRectifier.edgeContinuityScoreFromSamples(broken);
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
