"""Optional local OCR integration checks; fixtures are generated synthetic tables."""
import io
import unittest
from PIL import Image, ImageDraw, ImageFont
from recognize import recognize

FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"


def table(printed=False):
    headers = ["姓名", "性别", "年龄", "诊断", "术眼", "管床", "手术医生", "术式"] if printed else ["住院类型", "姓名", "性别", "年龄", "诊断", "手术医生", "管床"]
    widths = [210, 90, 90, 500, 100, 210, 250, 150] if printed else [150, 210, 90, 90, 500, 250, 210]
    image = Image.new("RGB", (sum(widths) + 2, 412), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(FONT, 28)
    draw.rectangle((0, 0, image.width, 65), fill="#a5d8bd")
    draw.text((20, 10), "2026.10.29 手术日", font=font, fill="black")
    values = [headers]
    for suffix in ["甲", "乙", "丙"]:
        patient = "模拟患者" + suffix
        row = [patient, "女", "42", "合成诊断\n角膜检查记录", "os", "模拟管床甲", "模拟教授甲", "合成操作"] if printed else ["日间", patient, "女", "42", "合成诊断\n角膜检查记录", "模拟教授甲", "模拟管床甲"]
        values.append(row)
    for row_index, row in enumerate(values):
        x = 1; y = 65 + row_index * 86
        for width, text in zip(widths, row):
            draw.rectangle((x, y, x + width, y + 86), fill="#04b1e2" if row_index == 0 else "white", outline="black", width=2)
            draw.multiline_text((x + 6, y + 5), text, font=font, fill="black", spacing=4)
            x += width
    return image


def encoded(image):
    output = io.BytesIO(); image.save(output, format="PNG"); return output.getvalue()


class LocalRecognition(unittest.TestCase):
    def check_table(self, image, diagnosis_fragment="角膜检查记录"):
        result = recognize(encoded(image))
        self.assertEqual(result["date"], "2026-10-29")
        self.assertEqual(len(result["rows"]), 3)
        self.assertEqual([row["patientName"] for row in result["rows"]], ["模拟患者甲", "模拟患者乙", "模拟患者丙"])
        self.assertTrue(all(row["supervisingProfessor"] == "模拟教授甲" for row in result["rows"]))
        self.assertTrue(all(diagnosis_fragment in row["primaryDiagnosis"] and len(row["primaryDiagnosis"]) >= 10 for row in result["rows"]))

    def test_color_header_and_wrapped_diagnosis(self):
        self.check_table(table())

    def test_rotated_printed_table_with_ward_column_before_surgeon(self):
        self.check_table(table(printed=True).transpose(Image.Transpose.ROTATE_90))

    def test_large_phone_image_above_old_16_megapixel_limit(self):
        # This checks decode capacity; full multiline transcription is covered above.
        image = table(); self.check_table(image.resize((image.width * 6, image.height * 6)), diagnosis_fragment="角膜")


if __name__ == "__main__":
    unittest.main()
