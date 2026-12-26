// Adapted from ente/mobile_ocr (MIT License), upstream commit 0c68f88f20607cfcb10286422860350ccb024acd.
// Original copyright: Laurens Priem (2025). See android/THIRD_PARTY_NOTICES.md.
package jp.co.tsubame.taxi.ppocr

import android.graphics.PointF
import android.graphics.RectF

data class TextBox(val points: List<PointF>) {
    fun boundingRect(): RectF {
        if (points.isEmpty()) return RectF()
        var minX = points[0].x
        var maxX = points[0].x
        var minY = points[0].y
        var maxY = points[0].y
        for (point in points) {
            if (point.x < minX) minX = point.x
            if (point.x > maxX) maxX = point.x
            if (point.y < minY) minY = point.y
            if (point.y > maxY) maxY = point.y
        }
        return RectF(minX, minY, maxX, maxY)
    }
}
