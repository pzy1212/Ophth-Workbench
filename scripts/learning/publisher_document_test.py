"""Small synthetic regression check; never downloads publisher documents."""

import importlib.util
import pathlib
import unittest


spec = importlib.util.spec_from_file_location(
    "publisher_document", pathlib.Path(__file__).with_name("publisher_document.py"))
parser = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parser)


class PublisherDocumentTests(unittest.TestCase):
    def test_article_and_abstract_boundaries(self):
        paragraph = "Synthetic teaching article paragraph. " * 18
        html = ("<meta name='citation_title' content='Synthetic teaching article'>"
                "<meta name='citation_doi' content='10.1234/synthetic'>"
                "<meta name='citation_pdf_url' content='/article.pdf'>"
                "<nav>Outside navigation</nav><div class='c-article-body'>"
                "<h2>Case presentation</h2><p>10<sup>4</sup> and H<sub>2</sub>O. "
                + paragraph + "</p><p>" + paragraph
                + "</p><h2>Discussion</h2><p>" + paragraph
                + "</p><script>Untrusted script</script><form>Login form</form></div>")
        payload = {"format": "html", "text": html, "pmid": "12345678",
                   "expectedDoi": "10.1234/synthetic"}
        article = parser.parse(payload)
        self.assertTrue(article["fullText"])
        self.assertEqual(article["pdfUrl"], "/article.pdf")
        self.assertEqual(article["sections"][0]["id"], "pmid:12345678:section-0001")
        self.assertEqual(article["sections"][2]["title"], "Discussion")
        self.assertIn("10^4 and H_2O", article["sections"][0]["text"])
        self.assertNotIn("Outside navigation", str(article["sections"]))
        self.assertNotIn("Untrusted script", str(article["sections"]))
        self.assertFalse(parser.parse({**payload, "expectedDoi": "10.1234/other"})["fullText"])
        abstract = html.replace("c-article-body", "abstract")
        self.assertFalse(parser.parse({**payload, "text": abstract})["fullText"])
        structured = html.replace("<h2>Case presentation</h2>",
                                  "<div class='abstract'><h2>Case presentation</h2>") + "</div>"
        self.assertFalse(parser.parse({**payload, "text": structured})["fullText"])

    def test_pdf_pages_and_size_failure(self):
        prose = "Synthetic full article paragraph. " * 40
        article = parser.parse({"format": "pdf-text", "pmid": "12345678",
                                "expectedDoi": "10.1234/synthetic",
                                "text": "Synthetic article\n10.1234/synthetic\nIntroduction\n"
                                + prose + "\fDiscussion\n" + prose + "\nReferences\n"})
        self.assertTrue(article["fullText"])
        self.assertEqual(article["sections"][1]["locator"], "publisher:pdf:page-2")
        abstract = parser.parse({"format": "pdf-text", "pmid": "12345678",
                                 "expectedDoi": None, "text": "Abstract\nMethods\n" + prose
                                 + "\nConclusions\n" + prose})
        self.assertFalse(abstract["fullText"])
        with self.assertRaisesRegex(ValueError, "body_size_exceeded"):
            parser.parse({"format": "pdf-text", "pmid": "12345678",
                          "text": "Introduction\n" + "a" * 180001 + "\nDiscussion\n"})


if __name__ == "__main__":
    unittest.main()
