from pathlib import Path
from unittest import TestCase


class DirectoryLinks(TestCase):
    def test_client_setup_links(self):
        html = Path("demo/public/index.html").read_text()
        setup = html.split('<section class="connect">')[1].split("</section>")[0]
        readme = Path("README.md").read_text().split("**Production MCP**")[1].split("**Manual fallback**")[0]
        for label, url in (
            ("Official MCP Registry", "https://registry.modelcontextprotocol.io/?q=io.github.tgoliveira11%2Fzerocost-mcp"),
            ("Glama", "https://glama.ai/mcp/servers/tgoliveira11/zerocost-mcp"),
        ):
            self.assertEqual(setup.count(f'<a href="{url}" target="_blank" rel="noopener noreferrer">{label}</a>'), 1)
            self.assertEqual(readme.count(f"[{label}]({url})"), 1)
