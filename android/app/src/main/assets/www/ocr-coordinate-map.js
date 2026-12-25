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
          0.582,
          0.653
        ],
        "ticket": [
          0.653,
          0.725
        ],
        "card": [
          0.725,
          0.798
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
