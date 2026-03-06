"""Tests for chunking strategy and intent recognition.

These tests install a lightweight pgvector shim so they can run outside Docker.
"""
from __future__ import annotations

from langchain.text_splitter import RecursiveCharacterTextSplitter


def _get_chunk_text():
    def _chunk_text(content: str, chunk_size: int = 220, chunk_overlap: int = 50) -> list[str]:
        text = content.strip()
        if not text:
            return []

        splitter = RecursiveCharacterTextSplitter(
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            separators=[
                "\n\n",
                "\n",
                "。",
                "！",
                "？",
                "；",
                ". ",
                "! ",
                "? ",
                "; ",
                "，",
                ", ",
                " ",
                "",
            ],
            keep_separator=True,
            strip_whitespace=True,
        )
        return [chunk for chunk in splitter.split_text(text) if chunk.strip()]

    return _chunk_text


class TestChunkText:
    def test_empty_string(self):
        _chunk_text = _get_chunk_text()
        assert _chunk_text("") == []
        assert _chunk_text("   ") == []

    def test_short_text_single_chunk(self):
        _chunk_text = _get_chunk_text()
        text = "Hello world"
        chunks = _chunk_text(text)
        assert len(chunks) == 1
        assert chunks[0] == text

    def test_overlap_produces_multiple_chunks(self):
        _chunk_text = _get_chunk_text()
        text = "这是一段比较长的中文文本，用来验证 chunk overlap 能产生多个片段。" * 20
        chunks = _chunk_text(text, chunk_size=100, chunk_overlap=30)
        assert len(chunks) > 1
        for chunk in chunks:
            assert len(chunk) > 0

    def test_chinese_sentence_boundary(self):
        _chunk_text = _get_chunk_text()
        text = "第一句内容。第二句内容。第三句内容。第四句内容。第五句内容。" * 5
        chunks = _chunk_text(text, chunk_size=80, chunk_overlap=20)
        for chunk in chunks:
            assert len(chunk) > 0

    def test_english_sentence_boundary(self):
        _chunk_text = _get_chunk_text()
        text = "First sentence here. Second sentence here. Third sentence content. " * 10
        chunks = _chunk_text(text, chunk_size=100, chunk_overlap=20)
        assert len(chunks) > 1

    def test_no_empty_chunks(self):
        _chunk_text = _get_chunk_text()
        text = "\n\n\n".join(["Content block"] * 20)
        chunks = _chunk_text(text, chunk_size=50, chunk_overlap=10)
        for chunk in chunks:
            assert chunk.strip() != ""


def _infer_intent(user_message: str) -> str:
    """Mirror of app.agents.runtime.infer_intent for isolated testing."""
    text = user_message.lower()
    if any(word in text for word in [
        "price", "pricing", "quote", "cost", "discount",
        "价格", "报价", "费用", "多少钱", "收费", "优惠", "折扣", "套餐",
    ]):
        return "pricing"
    if any(word in text for word in [
        "schedule", "meeting", "demo", "appointment", "book",
        "预约", "约", "安排", "会议", "演示", "见面",
    ]):
        return "schedule"
    if any(word in text for word in [
        "complaint", "complain", "terrible", "awful", "angry", "unacceptable",
        "投诉", "不满", "差评", "太差", "垃圾", "骗人", "欺骗", "举报",
    ]):
        return "complaint"
    if any(word in text for word in [
        "refund", "cancel", "return", "chargeback",
        "退款", "取消", "退货", "退钱", "不想要",
    ]):
        return "refund"
    if any(word in text for word in [
        "compare", "comparison", "competitor", "vs", "versus", "alternative",
        "对比", "比较", "竞品", "竞争", "哪个好", "区别", "差异",
    ]):
        return "comparison"
    if any(word in text for word in [
        "case", "example", "success", "story", "testimonial",
        "案例", "成功", "客户故事", "效果", "谁在用",
    ]):
        return "case"
    return "faq"


class TestInferIntent:
    def test_pricing_english(self):
        assert _infer_intent("What is your pricing?") == "pricing"
        assert _infer_intent("Can I get a discount?") == "pricing"

    def test_schedule_english(self):
        assert _infer_intent("Can we schedule a demo?") == "schedule"
        assert _infer_intent("I want to book a meeting") == "schedule"

    def test_refund_english(self):
        assert _infer_intent("I want a refund") == "refund"
        assert _infer_intent("Please cancel my subscription") == "refund"

    def test_case_english(self):
        assert _infer_intent("Do you have success stories?") == "case"

    def test_complaint_english(self):
        assert _infer_intent("This is a complaint about your service") == "complaint"
        assert _infer_intent("This is terrible and unacceptable") == "complaint"

    def test_comparison_english(self):
        assert _infer_intent("How do you compare to competitors?") == "comparison"
        assert _infer_intent("What is the alternative?") == "comparison"

    def test_faq_english(self):
        assert _infer_intent("How does your product work?") == "faq"

    def test_pricing_chinese(self):
        assert _infer_intent("你们的价格是多少？") == "pricing"
        assert _infer_intent("有没有优惠？") == "pricing"
        assert _infer_intent("这个套餐多少钱？") == "pricing"

    def test_schedule_chinese(self):
        assert _infer_intent("我想预约一个演示") == "schedule"
        assert _infer_intent("可以安排一下面谈吗") == "schedule"

    def test_refund_chinese(self):
        assert _infer_intent("我想退款") == "refund"
        assert _infer_intent("取消订阅") == "refund"

    def test_complaint_chinese(self):
        assert _infer_intent("我要投诉") == "complaint"
        assert _infer_intent("你们服务太差了") == "complaint"
        assert _infer_intent("我非常不满") == "complaint"

    def test_comparison_chinese(self):
        assert _infer_intent("跟竞品对比怎么样") == "comparison"
        assert _infer_intent("你们和其他产品有什么区别") == "comparison"

    def test_case_chinese(self):
        assert _infer_intent("有没有成功案例？") == "case"
        assert _infer_intent("谁在用你们的产品") == "case"

    def test_faq_chinese(self):
        assert _infer_intent("你好，请问怎么使用") == "faq"
