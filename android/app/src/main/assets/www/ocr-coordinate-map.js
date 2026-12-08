window.TSUBAME_OCR_COORDINATE_MAP = {
  "version": 1,
  "document": "sales_report_front",
  "reference": {
    "image": "表面OCR基準サンプル_2026-11-28.webp",
    "width": 1053,
    "height": 1536,
    "coordinateSystem": "normalized_0_to_1",
    "alignment": "guided_camera_frame_crop; fixed_normalized_coordinates"
  },
  "fields": {
    "date": {
      "label": "日付",
      "rect": {
        "x": 0.30579,
        "y": 0.07682,
        "width": 0.10731,
        "height": 0.02734
      },
      "format": "yy/MM/dd",
      "whitelist": "0123456789/"
    },
    "start_time": {
      "label": "始業時刻",
      "rect": {
        "x": 0.17189,
        "y": 0.16471,
        "width": 0.05793,
        "height": 0.02669
      },
      "format": "HH:mm",
      "whitelist": "0123456789:"
    },
    "end_time": {
      "label": "終業時刻",
      "rect": {
        "x": 0.32764,
        "y": 0.16276,
        "width": 0.08072,
        "height": 0.03255
      },
      "format": "HH:mm",
      "whitelist": "0123456789:"
    },
    "operating_end_index": {
      "label": "営業回数・終業時累計",
      "rect": {
        "x": 0.385,
        "y": 0.231,
        "width": 0.065,
        "height": 0.022
      },
      "format": "index_integer",
      "whitelist": "0123456789"
    },
    "operating_start_index": {
      "label": "営業回数・始業時累計",
      "rect": {
        "x": 0.385,
        "y": 0.259,
        "width": 0.065,
        "height": 0.022
      },
      "format": "index_integer",
      "whitelist": "0123456789"
    },
    "dispatch_end_index": {
      "label": "迎車回数・終業時累計",
      "rect": {
        "x": 0.565,
        "y": 0.231,
        "width": 0.06,
        "height": 0.022
      },
      "format": "index_integer",
      "whitelist": "0123456789"
    },
    "dispatch_start_index": {
      "label": "迎車回数・始業時累計",
      "rect": {
        "x": 0.565,
        "y": 0.259,
        "width": 0.06,
        "height": 0.022
      },
      "format": "index_integer",
      "whitelist": "0123456789"
    },
    "operating_count": {
      "label": "営業回数",
      "rect": {
        "x": 0.38462,
        "y": 0.27995,
        "width": 0.06648,
        "height": 0.02279
      },
      "format": "integer",
      "whitelist": "0123456789"
    },
    "uncollected_revenue": {
      "label": "未収",
      "rect": {
        "x": 0.26,
        "y": 0.642,
        "width": 0.115,
        "height": 0.038
      },
      "format": "integer_yen",
      "whitelist": "0123456789,"
    },
    "cash_revenue": {
      "label": "現収",
      "rect": {
        "x": 0.25,
        "y": 0.742,
        "width": 0.13,
        "height": 0.05
      },
      "format": "integer_yen",
      "whitelist": "0123456789,"
    },
    "total_revenue": {
      "label": "総営収",
      "rect": {
        "x": 0.28965,
        "y": 0.61849,
        "width": 0.08072,
        "height": 0.03581
      },
      "format": "integer_yen",
      "whitelist": "0123456789,"
    },
    "salary_revenue": {
      "label": "給与対象営収",
      "rect": {
        "x": 0.67901,
        "y": 0.75521,
        "width": 0.2,
        "height": 0.04557
      },
      "format": "integer_yen",
      "whitelist": "0123456789,"
    }
  },
  "detailProfiles": {
    "compact": {
      "row": {
        "firstCenter": 0.0788,
        "rowStep": 0.03155,
        "tableLeft": 0.07,
        "maxRows": 30
      },
      "columns": {
        "boardTime": [
          0.124,
          0.162
        ],
        "alightTime": [
          0.162,
          0.198
        ],
        "duration": [
          0.198,
          0.232
        ],
        "dispatchMark": [
          0.232,
          0.264
        ],
        "boardPlace": [
          0.264,
          0.383
        ],
        "alightPlace": [
          0.383,
          0.518
        ],
        "distance": [
          0.518,
          0.55
        ],
        "cash": [
          0.586,
          0.648
        ],
        "ticket": [
          0.648,
          0.701
        ],
        "card": [
          0.701,
          0.765
        ]
      }
    },
    "offset": {
      "row": {
        "firstCenter": 0.128,
        "rowStep": 0.0282,
        "tableLeft": 0.07,
        "maxRows": 30
      },
      "columns": {
        "boardTime": [
          0.1,
          0.15
        ],
        "alightTime": [
          0.15,
          0.2
        ],
        "duration": [
          0.2,
          0.245
        ],
        "dispatchMark": [
          0.245,
          0.28
        ],
        "boardPlace": [
          0.304,
          0.431
        ],
        "alightPlace": [
          0.431,
          0.533
        ],
        "distance": [
          0.533,
          0.573
        ],
        "cash": [
          0.659,
          0.718
        ],
        "ticket": [
          0.718,
          0.786
        ],
        "card": [
          0.786,
          0.854
        ]
      }
    }
  },
  "requiredFrontFields": [
    "date",
    "start_time",
    "end_time",
    "operating_count",
    "dispatch_count",
    "total_revenue",
    "salary_revenue"
  ],
  "requiredDetailFields": [
    "rowNo",
    "boardTime",
    "alightTime",
    "duration",
    "dispatchMark",
    "boardPlace",
    "alightPlace",
    "distance",
    "cash",
    "ticket",
    "card"
  ],
  "validation": {
    "reference_expected": {
      "date": "26/11/28",
      "start_time": "05:44",
      "end_time": "16:21",
      "operating_count": 24,
      "total_revenue": 40410,
      "salary_revenue": 36800,
      "uncollected_revenue": 32710,
      "cash_revenue": 7700
    }
  }
};

async function readFixedCoordinateField(worker, canvas, fieldName) {
  const map = window.TSUBAME_OCR_COORDINATE_MAP;
  const field = map?.fields?.[fieldName];
  if (!field || !canvas) return [];

  // この座標表は基準写真専用。縦横比が異なる画像は位置ずれの危険があるため
  // 自動座標読み取りを停止し、通常OCR／手動確認に任せる。
  const reference = map.reference;
  const expectedRatio = Number(reference?.width) / Number(reference?.height);
  const actualRatio = Number(canvas.width) / Number(canvas.height);
  if (!Number.isFinite(expectedRatio) || !Number.isFinite(actualRatio) ||
      Math.abs(actualRatio / expectedRatio - 1) > 0.015) return [];
  const r = field.rect;
  const left = Math.max(0, Math.floor(r.x * canvas.width));
  const top = Math.max(0, Math.floor(r.y * canvas.height));
  const width = Math.min(canvas.width - left, Math.ceil(r.width * canvas.width));
  const height = Math.min(canvas.height - top, Math.ceil(r.height * canvas.height));
  if (width < 8 || height < 8) return [];

  const crop = document.createElement('canvas');
  const scale = 5;
  crop.width = width * scale;
  crop.height = height * scale;
  const ctx = crop.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.drawImage(canvas, left, top, width, height, 0, 0, crop.width, crop.height);

  const values = [];
  const whitelist = field.whitelist || '0123456789';
  // 累計指数は1つの数字ブロックとして扱うPSM 11が最も安定する。PSM 8/13も補助的に試す。
  const pageModes = field.format === 'index_integer' ? ['11', '8', '13'] : (fieldName === 'end_time' ? ['11'] : ['8', '13']);
  for (const psm of pageModes) {
    await worker.setParameters({
      tessedit_pageseg_mode: psm,
      preserve_interword_spaces: '1',
      user_defined_dpi: '400',
      tessedit_char_whitelist: whitelist
    });
    const result = await worker.recognize(crop);
    const raw = String(result?.data?.text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim();
    if (field.format === 'index_integer') {
      // 終業時・始業時の累計指数は100を超えるため、通常の回数欄とは別に最大5桁で読む。
      // 桁区切りカンマやOCRが混ぜた空白・記号だけを除去する。
      const digits = raw.replace(/[^0-9]/g, '');
      const value = digits ? Number(digits) : NaN;
      if (Number.isInteger(value) && value >= 0 && value <= 99999) values.push(value);
    } else if (field.format === 'integer' || field.format === 'integer_yen') {
      const digits = raw.replace(/[^0-9]/g, '');
      const value = digits ? Number(digits) : NaN;
      if (Number.isInteger(value) && value >= 0 && (field.format !== 'integer' || value <= 100)) values.push(value);
    } else if (field.format === 'yy/MM/dd') {
      const m = raw.match(/(\d{2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})/);
      if (m) values.push(m[1] + '/' + String(Number(m[2])).padStart(2,'0') + '/' + String(Number(m[3])).padStart(2,'0'));
    } else if (field.format === 'HH:mm') {
      const m = raw.match(/([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)/);
      if (m) values.push(String(Number(m[1])).padStart(2,'0') + ':' + m[2]);
    }
  }
  return values;
}
