// Every call to the server goes through here.
window.NoorApi = {
  async call(method, path, body) {
    const binary = body instanceof Blob;
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: body && !binary ? { 'content-type': 'application/json' } : {},
        body: body && (binary ? body : JSON.stringify(body)),
      });
    } catch {
      throw new Error('No connection. Check your internet and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
    return data;
  },
};
