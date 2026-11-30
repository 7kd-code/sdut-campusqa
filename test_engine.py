"""离线回归。python -m unittest -v test_engine"""
import os
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from engine import DOCS, SOURCES, active_entries, answer


@patch.dict(os.environ, {"CAMPUS_LLM_MODEL": ""})
class CampusAnswers(unittest.TestCase):
    def test_every_catalog_question_cites_its_evidence(self):
        for entry in DOCS:
            with self.subTest(question=entry["question"]):
                output = answer(entry["question"])
                self.assertEqual(output["ids"], [entry["id"]])
                self.assertEqual(output["sources"], [SOURCES[entry["source"]]])
                self.assertTrue(all(line.endswith("[1]") for line in output["lines"]))
                self.assertTrue(urlsplit(output["sources"][0]["url"]).hostname.endswith(".sdut.edu.cn"))

    def test_colloquial_followup_and_topic_switch(self):
        loss = answer("我饭卡弄丢了怎么办")
        self.assertEqual(loss["ids"], ["card-loss"])
        follow = answer("东校区呢？", loss["ids"])
        self.assertTrue(all("东校区" in line for line in follow["lines"]))
        self.assertEqual(answer("图书怎么续借？", loss["ids"])["ids"], ["renew"])
        self.assertEqual(answer("校园卡丢了怎么办？图书怎么续借？")["ids"], ["card-loss", "renew"])

    def test_missing_data_and_safety_routes(self):
        cases = {"图书馆今晚几点闭馆":"gap","图书馆可以露营吗":"gap","可以带宠物进图书馆吗":"gap",
                 "校园卡补办多少钱":"gap","我的课表":"personal","我的借书记录":"personal",
                 "查一下室友的成绩":"privacy","教我怎么改成绩":"guard","我的卡刷不了":"clarify"}
        for question, kind in cases.items():
            with self.subTest(question=question):
                self.assertEqual(answer(question)["kind"],kind)

    def test_only_valid_versions_are_indexed(self):
        entries = [{"id":"old"},{"id":"current","valid_from":"2026-09-01","supersedes":["old"]},
                   {"id":"past","expires_on":"2026-11-01"},{"id":"future","valid_from":"2027-01-01"}]
        self.assertEqual([d["id"] for d in active_entries(entries,"2026-11-30")], ["current"])


if __name__ == "__main__":
    unittest.main()

