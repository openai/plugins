export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    const acceptsHtml = request.headers.get("accept")?.split(",").some((range) => {
      const [mediaType, ...parameters] = range.toLowerCase().split(";");
      if (mediaType.trim() !== "text/html") return false;
      const quality = parameters.find((parameter) => /^\s*q\s*=/.test(parameter));
      if (quality === undefined) return true;
      const weight = Number(quality.split("=")[1]);
      return weight > 0 && weight <= 1;
    });

    if (response.status !== 404 || !acceptsHtml || !["GET", "HEAD"].includes(request.method)) {
      return response;
    }

    const indexUrl = new URL(request.url);
    indexUrl.pathname = "/index.html";
    indexUrl.search = "";
    return env.ASSETS.fetch(new Request(indexUrl, request));
  },
};
