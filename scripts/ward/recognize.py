"""Read a ward table from stdin, locally; never persist the image or transcription."""
import contextlib
import datetime
import io
import json
import re
import sys


def groups(values, distance=4):
    result = []
    for value in values:
        if not result or value - result[-1][-1] > distance:
            result.append([value])
        else:
            result[-1].append(value)
    return [round(sum(group) / len(group)) for group in result]


def recognize(data):
    import cv2
    import numpy as np
    from PIL import Image, ImageOps
    import onnxruntime as ort
    ort.disable_telemetry_events()
    from rapidocr import RapidOCR

    Image.MAX_IMAGE_PIXELS = 50_000_000
    with Image.open(io.BytesIO(data)) as source:
        if source.width < 80 or source.height < 25 or source.width * source.height > 50_000_000:
            raise ValueError("image_size")
        image = ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((3000, 3000))
    rgb = np.asarray(image)
    # Morphological grid extraction needs approximately horizontal/vertical rules.
    edges = cv2.Canny(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), 60, 160)
    segments = cv2.HoughLinesP(edges, 1, np.pi / 1800, 100, minLineLength=min(rgb.shape[:2]) // 5, maxLineGap=30)
    if segments is not None:
        angles = [((np.degrees(np.arctan2(y2 - y1, x2 - x1)) + 45) % 90) - 45 for x1, y1, x2, y2 in segments.reshape(-1, 4)]
        angles = [angle for angle in angles if abs(angle) < 12]
        if angles and abs(float(np.median(angles))) > .15:
            h, w = rgb.shape[:2]
            matrix = cv2.getRotationMatrix2D((w / 2, h / 2), float(np.median(angles)), 1.)
            rgb = cv2.warpAffine(rgb, matrix, (w, h), borderValue=(255, 255, 255))
    original = rgb.copy()
    engine = RapidOCR(params={"Global.log_level": "error", "EngineConfig.onnxruntime.intra_op_num_threads": 2, "EngineConfig.onnxruntime.inter_op_num_threads": 1})

    def read(crop, multiline=False):
        if not crop.size or min(crop.shape[:2]) < 3:
            return "", 0.
        crop = np.asarray(ImageOps.autocontrast(Image.fromarray(crop)))
        scale = max(1., min(4., 80. / crop.shape[0]))
        crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        crop = cv2.copyMakeBorder(crop, 8, 8, 8, 8, cv2.BORDER_CONSTANT, value=(255, 255, 255))
        result = engine(cv2.cvtColor(crop, cv2.COLOR_RGB2BGR), use_det=multiline, use_cls=False, text_score=0.)
        texts, scores = list(result.txts or []), list(result.scores or [])
        return "".join(texts).strip(), float(sum(scores) / len(scores)) if scores else 0.

    def lines(pixels):
        gray = cv2.cvtColor(pixels, cv2.COLOR_RGB2GRAY)
        binary = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15)
        binary = cv2.dilate(binary, np.ones((3, 3), np.uint8))
        h, w = gray.shape
        horizontal = cv2.morphologyEx(binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(40, w // 30), 1)))
        vertical_length = max(40, h // (6 if w > h * 2 else 30))
        vertical = cv2.morphologyEx(binary, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, vertical_length)))
        return horizontal, vertical

    # Straighten the grid before locating cells; this also handles phone perspective.
    horizontal, vertical = lines(rgb)
    grid = cv2.dilate(horizontal | vertical, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(grid, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if contours and rgb.shape[0] > rgb.shape[1]:
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) > rgb.shape[0] * rgb.shape[1] * .18:
            hull = cv2.convexHull(contour)
            corners = cv2.approxPolyDP(hull, .025 * cv2.arcLength(hull, True), True)
            if len(corners) == 4:
                points = corners.reshape(4, 2).astype(np.float32)
                ordered = np.array([points[np.argmin(points.sum(1))], points[np.argmin(np.diff(points, axis=1))], points[np.argmax(points.sum(1))], points[np.argmax(np.diff(points, axis=1))]])
                tl, tr, br, bl = ordered
                w = round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl)))
                h = round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr)))
                if min(w, h) > 100:
                    transform = cv2.getPerspectiveTransform(ordered, np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]))
                    rgb = cv2.warpPerspective(rgb, transform, (w, h), borderValue=(255, 255, 255))

    keywords = {"姓名": 4, "诊断": 4, "手术医生": 4, "性别": 1, "年龄": 1, "管床": 1, "眼别": 1, "麻醉": 1, "上级": 2, "教授": 2}
    candidates = []
    for rotation in range(4):
        pixels = np.ascontiguousarray(np.rot90(rgb, rotation))
        h, w = pixels.shape[:2]
        # All supported ward schedules are wider than tall after rotation.
        if w < h * .9:
            continue
        horizontal, vertical = lines(pixels)
        horizontal = cv2.dilate(horizontal, np.ones((max(3, h // 100), 1), np.uint8))
        vertical = cv2.dilate(vertical, np.ones((1, 3 if w > h * 2 else max(3, w // 45)), np.uint8))
        xs = groups(np.where((vertical > 0).mean(0) > .26)[0].tolist())
        ys = groups(np.where((horizontal > 0).mean(1) > .35)[0].tolist())
        # Image edges can coincide with clipped outer borders.
        xs = sorted(set(([0] if not xs or xs[0] > 8 else []) + xs + ([w - 1] if not xs or xs[-1] < w - 8 else [])))
        if len(xs) < 7 or len(ys) < 3:
            continue
        intervals = [(top, bottom) for top, bottom in zip(ys, ys[1:]) if bottom - top >= 12]
        if not intervals or len(intervals) > 202:
            continue
        header_candidates = []
        for row_index, (top, bottom) in enumerate(intervals[:3]):
            header_text, _ = read(pixels[top + 3:bottom - 2, 2:w - 2], multiline=True)
            score = sum(weight for word, weight in keywords.items() if word in header_text)
            header_candidates.append((score, row_index))
        score, header_index = max(header_candidates)
        candidates.append((score, pixels, xs, intervals, header_index, rotation))
    if not candidates or max(item[0] for item in candidates) < 4:
        raise ValueError("table_not_found")
    _, pixels, xs, intervals, header_index, rotation = max(candidates, key=lambda item: item[0])
    h, w = pixels.shape[:2]

    def cell(column, top, bottom, multiline=False):
        return read(pixels[max(0, top + 3):min(h, bottom - 2), max(0, xs[column] + 3):min(w, xs[column + 1] - 2)], multiline)

    header_top, header_bottom = intervals[header_index]
    headers = [cell(column, header_top, header_bottom, multiline=True)[0].replace(" ", "") for column in range(len(xs) - 1)]
    def find(labels, fallback):
        for label in labels:
            for index, value in enumerate(headers):
                if label in value:
                    return index
        return fallback
    diagnosis_col = find(["诊断"], max(range(2, min(8, len(xs) - 2)), key=lambda index: xs[index + 1] - xs[index]))
    name_col = find(["姓名"], 1)
    professor_col = find(["手术医生", "手术医", "手术", "主刀", "术者", "上级教授", "教授", "上级"], -1)
    if professor_col < 0:
        next_col = min(diagnosis_col + 1, len(xs) - 2)
        probes = [cell(next_col, top, bottom, multiline=True)[0].replace(" ", "").lower() for top, bottom in intervals[header_index + 1:header_index + 4]]
        # Printed schedules put 术眼、管床 before 手术医生; spreadsheet schedules
        # put 手术医生 immediately after 诊断. Never choose the intervening 管床.
        narrow_eye_column = xs[next_col + 1] - xs[next_col] < .8 * (xs[name_col + 1] - xs[name_col])
        offset = 3 if narrow_eye_column or any(re.search(r"[o0][dsu]", value) for value in probes) else 1
        professor_col = min(diagnosis_col + offset, len(xs) - 2)
    date_text, _ = read(pixels[:min(h, header_bottom), :], multiline=True)
    upright_original = np.ascontiguousarray(np.rot90(original, rotation))
    original_date, _ = read(upright_original[:max(80, upright_original.shape[0] // 5)], multiline=True)
    date_text = original_date + date_text
    date_match = re.search(r"(20\d{2})\s*[.年/\-]\s*(\d{1,2})\s*[.月/\-]\s*(\d{1,2})", date_text)
    date = None
    if date_match:
        try:
            date = datetime.date(*map(int, date_match.groups())).isoformat()
        except ValueError:
            pass
    rows = []
    for top, bottom in intervals[header_index + 1:]:
        name, name_score = cell(name_col, top, bottom, multiline=True)
        diagnosis, diagnosis_score = cell(diagnosis_col, top, bottom, multiline=True)
        professor, professor_score = cell(professor_col, top, bottom, multiline=True)
        if not name and not diagnosis:
            continue
        rows.append({"patientName": name.replace(" ", ""), "primaryDiagnosis": diagnosis, "supervisingProfessor": professor.replace(" ", ""), "confidence": round(min(name_score, diagnosis_score, professor_score), 3)})
    if not rows or len(rows) > 200:
        raise ValueError("table_empty")
    return {"date": date, "rows": rows}


if __name__ == "__main__":
    try:
        data = sys.stdin.buffer.read(8 * 1024 * 1024 + 1)
        if len(data) > 8 * 1024 * 1024:
            raise ValueError("image_size")
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            result = recognize(data)
        print(json.dumps(result, ensure_ascii=False))
    except Exception:
        print(json.dumps({"error": "recognition_failed"}))
        sys.exit(1)
