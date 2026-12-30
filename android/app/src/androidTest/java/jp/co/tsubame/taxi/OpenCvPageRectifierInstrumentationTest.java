package jp.co.tsubame.taxi;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.opencv.core.Point;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class OpenCvPageRectifierInstrumentationTest {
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
      double topY=(ordered[0].y+ordered[1].y)*.5;
      double bottomY=(ordered[2].y+ordered[3].y)*.5;
      assertTrue("top/bottom swapped at "+angle,topY<bottomY);
    }
  }

  @Test public void openCvActuallyRectifiesSyntheticFortyFiveDegreePage() throws Exception {
    Bitmap source=Bitmap.createBitmap(1500,1500,Bitmap.Config.ARGB_8888);
    Canvas canvas=new Canvas(source);
    canvas.drawColor(Color.rgb(48,48,48));
    Paint paper=new Paint(Paint.ANTI_ALIAS_FLAG);
    canvas.save();
    canvas.translate(750,750);
    canvas.rotate(45f);
    paper.setStyle(Paint.Style.FILL);
    paper.setColor(Color.WHITE);
    canvas.drawRect(-300,-475,300,475,paper);
    paper.setStyle(Paint.Style.STROKE);
    paper.setStrokeWidth(16f);
    paper.setColor(Color.BLACK);
    canvas.drawRect(-300,-475,300,475,paper);
    canvas.restore();

    OpenCvPageRectifier.Result result=null;
    try {
      result=OpenCvPageRectifier.rectify(source);
      assertNotNull("OpenCV should detect and rectify the synthetic page",result);
      assertNotNull(result.bitmap);
      assertTrue("portrait page output must remain portrait",result.bitmap.getWidth()<result.bitmap.getHeight());
      JSONObject evidence=result.evidence;
      assertEquals("confirmed",evidence.getString("status"));
      assertTrue("quality score should be present",evidence.getDouble("qualityScore")>=.16d);
      JSONArray corners=evidence.getJSONArray("corners");
      assertEquals(4,corners.length());
      for(int i=0;i<4;i++)for(int j=i+1;j<4;j++) {
        JSONObject a=corners.getJSONObject(i),b=corners.getJSONObject(j);
        assertTrue("reported corners must be unique",
            Math.hypot(a.getDouble("x")-b.getDouble("x"),a.getDouble("y")-b.getDouble("y"))>.01d);
      }
    } finally {
      if(result!=null&&result.bitmap!=null&&!result.bitmap.isRecycled())result.bitmap.recycle();
      if(!source.isRecycled())source.recycle();
    }
  }
}
