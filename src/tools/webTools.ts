import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as cheerio from "cheerio";

export function registerWebTools(server: McpServer) {
  server.registerTool(
    "scrape_url",
    {
      description:
        "Fetch a URL and return the visible text content of the page. Strips HTML tags, scripts, and styles. Returns clean, readable text.",
      inputSchema: {
        url: z.string().url().describe("The URL to scrape (e.g. https://example.com)"),
        max_length: z
          .number()
          .min(100)
          .max(500_000)
          .optional()
          .default(100_000)
          .describe("Maximum characters to return. Default 100000, max 500000."),
      },
    },
    async ({ url, max_length }) => {
      try {
        const response = await fetch(url, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8",
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (!response.ok) {
          return {
            content: [{ type: "text" as const, text: `Failed to fetch ${url}: HTTP ${response.status} ${response.statusText}` }],
          };
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("text/html") && !contentType.includes("html")) {
          const text = await response.text();
          return {
            content: [
              {
                type: "text" as const,
                text:
                  text.length > max_length
                    ? text.slice(0, max_length) + "\n\n... [truncated]"
                    : text,
              },
            ],
          };
        }

        const html = await response.text();
        const $ = cheerio.load(html);
        $("script, style, noscript, iframe, nav, footer, head").remove();
        let text = $("body").text();
        text = text.replace(/\s+/g, " ").replace(/\n\s*\n/g, "\n\n").trim();

        if (text.length === 0) {
          return {
            content: [{ type: "text" as const, text: `Page fetched successfully but no visible text content found: ${url}` }],
          };
        }

        const title = $("title").text().trim();
        const header = title ? `Page: ${title}\nURL: ${url}\n\n` : `URL: ${url}\n\n`;
        const fullText = header + text;
        const result =
          fullText.length > max_length
            ? fullText.slice(0, max_length) + "\n\n... [truncated]"
            : fullText;

        return {
          content: [{ type: "text" as const, text: result }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text" as const, text: `Error scraping URL ${url}: ${message}` }],
          isError: true,
        };
      }
    }
  );

  // Register websearch tool
  const SEARXNG_BASE_URL = process.env.SEARXNG_URL ?? "http://localhost:5001";

  server.registerTool(
    "websearch",
    {
      description:
        "Search the web using a self-hosted SearXNG instance. Returns a list of results with titles, URLs, and snippets.",
      inputSchema: {
        query: z
          .string()
          .describe("The search query string."),
        limit: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe("Maximum number of results to return. Default 5, max 20."),
      },
    },
    async ({ query, limit }) => {
      try {
        const base = SEARXNG_BASE_URL.replace(/\/+$/, "");
        const headers = {
          // NB: o WAF da Vercel bloqueia (403) o UA "Macintosh; Intel Mac OS X 10_15_7 ... Chrome/125.0.0.0".
          // Um UA de Chrome no Windows passa normalmente.
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        };

        // 1) Tenta a API JSON (mais limpa).
        let results: Array<{ title: string; url: string; snippet: string }> = [];
        let source = "json";

        try {
          const jsonUrl = `${base}/search?q=${encodeURIComponent(query)}&format=json`;
          const jsonRes = await fetch(jsonUrl, {
            headers: { ...headers, Accept: "application/json" },
            signal: AbortSignal.timeout(10_000),
          });

          if (jsonRes.ok) {
            const ct = jsonRes.headers.get("content-type") ?? "";
            if (ct.includes("application/json")) {
              const data = (await jsonRes.json()) as {
                results?: Array<{ title?: string; url?: string; content?: string }>;
              };
              results = (data.results ?? []).map((r) => ({
                title: r.title ?? "",
                url: r.url ?? "",
                snippet: (r.content ?? "").trim(),
              }));
            } else {
              // Servidor ignorou format=json e devolveu HTML.
              source = "html";
            }
          } else {
            // API JSON bloqueada (ex.: 403).
            source = "html";
          }
        } catch {
          source = "html";
        }

        // 2) Fallback: raspa o HTML da página de resultados.
        if (results.length === 0 && source === "html") {
          const htmlUrl = `${base}/search?q=${encodeURIComponent(query)}`;
          const htmlRes = await fetch(htmlUrl, {
            headers: { ...headers, Accept: "text/html" },
            signal: AbortSignal.timeout(10_000),
          });
          if (!htmlRes.ok) {
            throw new Error(`HTTP error! status: ${htmlRes.status}`);
          }
          const html = await htmlRes.text();
          const $ = cheerio.load(html);
          results = [];
          $("article.result").each((_, el) => {
            const a = $(el).find("h3 a");
            results.push({
              title: a.text().replace(/\s+/g, " ").trim(),
              url: a.attr("href") ?? "",
              snippet: $(el).find("p.content").text().replace(/\s+/g, " ").trim(),
            });
          });
        }

        // 3) Normaliza e deduplica (ignora query e barra final).
        const seen = new Set<string>();
        const dedupeKey = (url: string) =>
          url.split("?")[0].replace(/\/+$/, "").toLowerCase();

        const clean = results
          .filter((r) => r.title && r.url)
          .filter((r) => {
            const key = dedupeKey(r.url);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, limit);

        if (clean.length === 0) {
          return {
            content: [{ type: "text" as const, text: "No results found." }],
          };
        }

        return {
          content: [{ type: "text" as const, text: JSON.stringify(clean, null, 2) }],
        };
      } catch (error) {
        const e = error as Error & { cause?: unknown };
        const cause = e.cause as { code?: string; message?: string } | string | undefined;
        const causeMsg =
          typeof cause === "object" && cause !== null
            ? cause.code ?? cause.message ?? JSON.stringify(cause)
            : typeof cause === "string"
              ? cause
              : undefined;
        const message = causeMsg ? `${e.message} (${causeMsg})` : e.message ?? String(error);
        return {
          content: [{ type: "text" as const, text: `Error searching for '${query}': ${message}` }],
          isError: true,
        };
      }
    }
  );
}
