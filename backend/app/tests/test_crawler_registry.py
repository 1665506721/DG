import pytest

from app.services import crawler_registry
from app.services.crawler_registry import (
    _extract_hn_item_id,
    _extract_reddit_json_url,
    _extract_webpage_blocks,
    _strip_html,
    crawl_comments,
    list_supported_platforms,
    validate_crawl_target,
)


def test_extract_hn_item_id_from_numeric():
    assert _extract_hn_item_id("123456") == 123456


def test_extract_hn_item_id_from_url():
    assert _extract_hn_item_id("https://news.ycombinator.com/item?id=42") == 42


def test_extract_reddit_json_url_from_id():
    assert _extract_reddit_json_url("abc123") == "https://www.reddit.com/comments/abc123.json"


def test_extract_reddit_json_url_from_url():
    url = "https://www.reddit.com/r/Python/comments/abc123/post_title"
    assert _extract_reddit_json_url(url) == f"{url}.json"


def test_extract_reddit_json_url_invalid():
    with pytest.raises(ValueError):
        _extract_reddit_json_url("https://www.reddit.com/r/Python/")


def test_strip_html():
    assert _strip_html("<p>Hello&nbsp;<b>World</b></p>") == "Hello World"


def test_supported_platforms_include_webpage_only_for_custom_urls():
    platforms = [item["platform"] for item in list_supported_platforms()]
    assert platforms == ["webpage", "hackernews", "reddit"]
    assert "weibo" not in platforms
    assert "xiaohongshu" not in platforms


def test_validate_crawl_target_rejects_unsupported_platforms():
    with pytest.raises(ValueError, match="unsupported platform"):
        validate_crawl_target("weibo", "https://weibo.com/detail/123456")


def test_validate_crawl_target_webpage_requires_http_url():
    with pytest.raises(ValueError, match="http or https"):
        validate_crawl_target("webpage", "ftp://example.com/file.txt")


def test_extract_webpage_blocks_prefers_primary_content():
    html = """
    <html>
      <head><title>Example Article</title></head>
      <body>
        <main>
          <p>This is the first long paragraph inside the main content area for the article body.</p>
          <p>This is the second long paragraph that should be extracted for the webpage crawler.</p>
        </main>
        <footer><p>Short footer text.</p></footer>
      </body>
    </html>
    """
    title, blocks = _extract_webpage_blocks(html, max_comments=5)
    assert title == "Example Article"
    assert any("first long paragraph" in block for block in blocks)
    assert all("footer" not in block.lower() for block in blocks)


def test_extract_webpage_blocks_falls_back_to_visible_text():
    html = """
    <html>
      <head><title>Fallback Example</title></head>
      <body>
        <div>This fallback paragraph is long enough to be captured when no article or main tag exists on the page.</div>
        <div>Another descriptive fallback paragraph keeps the extraction result useful for the RAG pipeline.</div>
      </body>
    </html>
    """
    title, blocks = _extract_webpage_blocks(html, max_comments=5)
    assert title == "Fallback Example"
    assert len(blocks) >= 2
    assert any("fallback paragraph" in block.lower() for block in blocks)


def test_crawl_comments_webpage_builds_crawled_comment_blocks(monkeypatch):
    monkeypatch.setattr(
        crawler_registry,
        "_fetch_webpage_html",
        lambda _target: (
            "https://example.com/post",
            """
            <html>
              <head><title>Web Page Title</title></head>
              <body>
                <article>
                  <p>This is a long paragraph for webpage crawling that should become a chunk.</p>
                  <p>This is another long paragraph used to verify comment generation.</p>
                </article>
              </body>
            </html>
            """,
        ),
    )
    comments = crawl_comments("webpage", "https://example.com/post", 5)
    assert len(comments) >= 2
    assert comments[0].author == "webpage"
    assert comments[0].source_url == "https://example.com/post"
    assert comments[0].comment_id
    assert any("Web Page Title" in item.content for item in comments)


def test_crawl_comments_webpage_rejects_private_hosts(monkeypatch):
    monkeypatch.setattr(crawler_registry, "socket", type("SocketStub", (), {
        "SOCK_STREAM": object(),
        "gaierror": OSError,
        "getaddrinfo": staticmethod(lambda *_args, **_kwargs: [(None, None, None, None, ("127.0.0.1", 80))]),
    }))
    with pytest.raises(ValueError, match="non-public IP"):
        crawler_registry._assert_public_http_host("http://127.0.0.1/path")
