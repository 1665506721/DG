from __future__ import annotations

import hashlib
import html
import ipaddress
import re
import socket
from dataclasses import dataclass
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import httpx

_HTTP_TIMEOUT_SECONDS = 20.0
_MAX_REDIRECTS = 5
_MAX_HTML_BYTES = 2_000_000
_MIN_PRIMARY_CONTENT_CHARS = 240
_MIN_BLOCK_CHARS = 40
_HTTP_USER_AGENT = "ai-sales-system/0.1 (+https://localhost)"
_IGNORED_TAGS = {"script", "style", "noscript", "svg", "canvas", "iframe", "template"}
_BLOCK_TAGS = {
    "article",
    "aside",
    "blockquote",
    "dd",
    "div",
    "dl",
    "dt",
    "figcaption",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "td",
    "th",
    "tr",
    "ul",
}
_BLOCKED_HOSTS = {
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata",
    "169.254.169.254",
    "100.100.100.200",
}


@dataclass
class CrawledComment:
    comment_id: str
    author: str
    content: str
    source_url: str
    created_at: str


class _VisibleTextHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._stack: list[tuple[str, dict[str, str]]] = []
        self._ignored_depth = 0
        self._title_parts: list[str] = []
        self._buffer_parts: list[str] = []
        self._preferred_blocks: list[str] = []
        self._fallback_blocks: list[str] = []

    @property
    def title(self) -> str:
        return _normalize_text(" ".join(self._title_parts))

    @property
    def preferred_blocks(self) -> list[str]:
        return _dedupe_blocks(self._preferred_blocks)

    @property
    def fallback_blocks(self) -> list[str]:
        return _dedupe_blocks(self._fallback_blocks)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        normalized_attrs = {key.lower(): (value or "") for key, value in attrs}
        self._stack.append((tag.lower(), normalized_attrs))
        if tag.lower() in _IGNORED_TAGS:
            self._flush_buffer()
            self._ignored_depth += 1
            return
        if tag.lower() in _BLOCK_TAGS:
            self._flush_buffer()

    def handle_endtag(self, tag: str) -> None:
        normalized = tag.lower()
        if normalized in _BLOCK_TAGS:
            self._flush_buffer()
        if normalized in _IGNORED_TAGS and self._ignored_depth > 0:
            self._ignored_depth -= 1

        for index in range(len(self._stack) - 1, -1, -1):
            if self._stack[index][0] == normalized:
                del self._stack[index]
                break

    def handle_data(self, data: str) -> None:
        if self._ignored_depth > 0:
            return
        text = _normalize_text(data)
        if not text:
            return
        if self._is_inside("title"):
            self._title_parts.append(text)
            return
        self._buffer_parts.append(text)

    def close(self) -> None:
        self._flush_buffer()
        super().close()

    def _flush_buffer(self) -> None:
        text = _normalize_text(" ".join(self._buffer_parts))
        self._buffer_parts = []
        if len(text) < _MIN_BLOCK_CHARS:
            return
        if self._in_primary_content():
            self._preferred_blocks.append(text)
        self._fallback_blocks.append(text)

    def _in_primary_content(self) -> bool:
        for tag, attrs in self._stack:
            if tag in {"article", "main"}:
                return True
            if attrs.get("role", "").strip().lower() == "main":
                return True
            if tag == "div":
                classes = attrs.get("class", "").lower()
                identifier = attrs.get("id", "").lower()
                if any(token in classes for token in ("content", "article", "post-body", "post-content", "entry-content", "main-content")):
                    return True
                if any(token in identifier for token in ("content", "article", "post-body", "post-content", "entry-content", "main-content")):
                    return True
        return False

    def _is_inside(self, tag_name: str) -> bool:
        return any(tag == tag_name for tag, _attrs in self._stack)


def _normalize_text(raw_text: str) -> str:
    value = html.unescape(raw_text or "")
    return re.sub(r"\s+", " ", value).strip()


def _strip_html(raw_text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw_text or "")
    return _normalize_text(text)


def _dedupe_blocks(blocks: list[str]) -> list[str]:
    deduped: list[str] = []
    seen: set[str] = set()
    for block in blocks:
        normalized = _normalize_text(block)
        if len(normalized) < _MIN_BLOCK_CHARS:
            continue
        key = normalized.lower()
        if key in seen:
            continue
        seen.add(key)
        deduped.append(normalized)
    return deduped


def _extract_hn_item_id(target: str) -> int:
    target = target.strip()
    if target.isdigit():
        return int(target)

    match = re.search(r"[?&]id=(\d+)", target)
    if match:
        return int(match.group(1))

    raise ValueError("HackerNews target must be an item id or item URL with ?id=")


def _extract_reddit_json_url(target: str) -> str:
    value = target.strip()
    if not value:
        raise ValueError("Reddit target cannot be empty")

    if value.startswith("http://") or value.startswith("https://"):
        base = value.split("?")[0].rstrip("/")
        if not base.endswith(".json"):
            base = f"{base}.json"
        if "/comments/" not in base:
            raise ValueError("Reddit target URL must contain /comments/{post_id}")
        return base

    if re.fullmatch(r"[A-Za-z0-9_]+", value):
        return f"https://www.reddit.com/comments/{value}.json"

    raise ValueError("Reddit target must be post id or comments URL")


def _validate_webpage_url(target: str) -> str:
    value = target.strip()
    if not value:
        raise ValueError("Webpage target cannot be empty")

    parsed = urlparse(value)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise ValueError("Webpage target must use http or https")
    if not parsed.netloc:
        raise ValueError("Webpage target must be a full URL")
    if parsed.username or parsed.password:
        raise ValueError("Webpage target must not include credentials")
    if parsed.hostname is None:
        raise ValueError("Webpage target host is invalid")
    return value


def _assert_public_http_host(target_url: str) -> None:
    parsed = urlparse(target_url)
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("Webpage target host is invalid")
    if host in _BLOCKED_HOSTS:
        raise ValueError("Webpage target host is not allowed")

    try:
        addresses = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"Unable to resolve host: {host}") from exc

    if not addresses:
        raise ValueError(f"Unable to resolve host: {host}")

    for item in addresses:
        sockaddr = item[4]
        raw_ip = sockaddr[0]
        ip = ipaddress.ip_address(raw_ip)
        if not ip.is_global:
            raise ValueError("Webpage target resolved to a non-public IP address")


def _fetch_webpage_html(target: str) -> tuple[str, str]:
    current_url = _validate_webpage_url(target)
    headers = {"User-Agent": _HTTP_USER_AGENT, "Accept": "text/html,application/xhtml+xml"}

    with httpx.Client(timeout=_HTTP_TIMEOUT_SECONDS, headers=headers) as client:
        for _ in range(_MAX_REDIRECTS + 1):
            _assert_public_http_host(current_url)
            with client.stream("GET", current_url, follow_redirects=False) as response:
                status = response.status_code
                if status in {301, 302, 303, 307, 308}:
                    location = response.headers.get("location")
                    if not location:
                        raise ValueError("Redirect response missing location header")
                    current_url = _validate_webpage_url(urljoin(str(response.request.url), location))
                    continue

                if status != 200:
                    raise ValueError(f"Webpage request failed with status {status}")

                content_type = response.headers.get("content-type", "").lower()
                if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                    raise ValueError("Webpage response is not HTML")

                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > _MAX_HTML_BYTES:
                        raise ValueError("Webpage response exceeded size limit")

                encoding = response.encoding or "utf-8"
                try:
                    html_text = body.decode(encoding, errors="ignore")
                except LookupError:
                    html_text = body.decode("utf-8", errors="ignore")
                return current_url, html_text

        raise ValueError("Too many redirects while fetching webpage")


def _extract_webpage_blocks(html_text: str, max_comments: int) -> tuple[str, list[str]]:
    parser = _VisibleTextHTMLParser()
    parser.feed(html_text)
    parser.close()

    title = parser.title
    preferred_blocks = parser.preferred_blocks
    fallback_blocks = parser.fallback_blocks
    primary_chars = sum(len(block) for block in preferred_blocks)

    chosen = preferred_blocks if primary_chars >= _MIN_PRIMARY_CONTENT_CHARS else fallback_blocks
    if not chosen:
        raise ValueError("Webpage content extraction produced no visible text")

    if title and chosen and title.lower() == chosen[0].lower():
        blocks = chosen[:max_comments]
    elif title:
        blocks = [title, *chosen][:max_comments]
    else:
        blocks = chosen[:max_comments]

    if not blocks:
        raise ValueError("Webpage content extraction produced no usable blocks")
    return title, blocks


def _build_webpage_comments(final_url: str, title: str, blocks: list[str]) -> list[CrawledComment]:
    fetched_at = datetime.now(timezone.utc).isoformat()
    url_hash = hashlib.sha1(final_url.encode("utf-8")).hexdigest()[:12]
    comments: list[CrawledComment] = []

    for index, block in enumerate(blocks):
        content = block
        if index == 0 and title and block == title:
            content = f"Title: {title}"
        comments.append(
            CrawledComment(
                comment_id=f"{url_hash}-{index}",
                author="webpage",
                content=content,
                source_url=final_url,
                created_at=fetched_at,
            )
        )
    return comments


def _collect_hn_comments(node: dict, out: list[CrawledComment], max_comments: int) -> None:
    if len(out) >= max_comments:
        return

    children = node.get("children") or []
    for child in children:
        if len(out) >= max_comments:
            return
        text = _strip_html(str(child.get("text") or ""))
        if text:
            created_at = datetime.fromtimestamp(int(child.get("created_at_i") or 0), tz=timezone.utc).isoformat()
            out.append(
                CrawledComment(
                    comment_id=str(child.get("id") or ""),
                    author=str(child.get("author") or "unknown"),
                    content=text,
                    source_url=f"https://news.ycombinator.com/item?id={child.get('id')}",
                    created_at=created_at,
                )
            )
        _collect_hn_comments(child, out, max_comments)


def _collect_reddit_comments(node: dict, out: list[CrawledComment], max_comments: int) -> None:
    if len(out) >= max_comments:
        return

    kind = str(node.get("kind") or "")
    data = node.get("data") or {}
    if kind == "t1":
        body = _strip_html(str(data.get("body") or ""))
        if body:
            created_at = datetime.fromtimestamp(float(data.get("created_utc") or 0), tz=timezone.utc).isoformat()
            permalink = str(data.get("permalink") or "")
            out.append(
                CrawledComment(
                    comment_id=str(data.get("id") or ""),
                    author=str(data.get("author") or "unknown"),
                    content=body,
                    source_url=f"https://www.reddit.com{permalink}" if permalink else "https://www.reddit.com",
                    created_at=created_at,
                )
            )

    replies = data.get("replies")
    if isinstance(replies, dict):
        children = (replies.get("data") or {}).get("children") or []
        for child in children:
            if len(out) >= max_comments:
                return
            _collect_reddit_comments(child, out, max_comments)


def crawl_hackernews_comments(target: str, max_comments: int) -> list[CrawledComment]:
    item_id = _extract_hn_item_id(target)
    with httpx.Client(timeout=_HTTP_TIMEOUT_SECONDS, follow_redirects=True, headers={"User-Agent": _HTTP_USER_AGENT}) as client:
        res = client.get(f"https://hn.algolia.com/api/v1/items/{item_id}")
        res.raise_for_status()
        data = res.json()

    comments: list[CrawledComment] = []
    _collect_hn_comments(data, comments, max_comments)
    return comments


def crawl_reddit_comments(target: str, max_comments: int) -> list[CrawledComment]:
    url = _extract_reddit_json_url(target)
    headers = {"User-Agent": _HTTP_USER_AGENT}
    with httpx.Client(timeout=_HTTP_TIMEOUT_SECONDS, follow_redirects=True, headers=headers) as client:
        res = client.get(url)
        res.raise_for_status()
        payload = res.json()

    if not isinstance(payload, list) or len(payload) < 2:
        return []

    comments_root = payload[1]
    children = (comments_root.get("data") or {}).get("children") or []
    comments: list[CrawledComment] = []
    for child in children:
        if len(comments) >= max_comments:
            break
        _collect_reddit_comments(child, comments, max_comments)
    return comments


def crawl_webpage_comments(target: str, max_comments: int) -> list[CrawledComment]:
    final_url, html_text = _fetch_webpage_html(target)
    title, blocks = _extract_webpage_blocks(html_text, max_comments)
    return _build_webpage_comments(final_url, title, blocks)


def validate_crawl_target(platform: str, target: str) -> str:
    key = platform.strip().lower()
    if key == "hackernews":
        _extract_hn_item_id(target)
        return target.strip()
    if key == "reddit":
        return _extract_reddit_json_url(target)
    if key == "webpage":
        return _validate_webpage_url(target)
    raise ValueError(f"unsupported platform: {platform}")


def crawl_comments(platform: str, target: str, max_comments: int) -> list[CrawledComment]:
    key = platform.strip().lower()
    if key == "hackernews":
        return crawl_hackernews_comments(target, max_comments)
    if key == "reddit":
        return crawl_reddit_comments(target, max_comments)
    if key == "webpage":
        return crawl_webpage_comments(target, max_comments)
    raise ValueError(f"unsupported platform: {platform}")


def list_supported_platforms() -> list[dict]:
    return [
        {
            "platform": "webpage",
            "label": "Web Page",
            "target_hint": "Public article, post, or help-center URL. Static HTML only; JavaScript-rendered pages are not supported.",
            "example_target": "https://example.com/blog/how-to-run-sales-discovery",
            "disabled": False,
        },
        {
            "platform": "hackernews",
            "label": "Hacker News",
            "target_hint": "HN item URL or story id, e.g. https://news.ycombinator.com/item?id=123",
            "example_target": "https://news.ycombinator.com/item?id=8863",
            "disabled": False,
        },
        {
            "platform": "reddit",
            "label": "Reddit",
            "target_hint": "Reddit comments URL or post id, e.g. https://www.reddit.com/r/Python/comments/abc123/title",
            "example_target": "https://www.reddit.com/r/Python/comments/abc123/post_title",
            "disabled": False,
        },
    ]
