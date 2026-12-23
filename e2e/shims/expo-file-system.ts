export class File {
  constructor(public uri: string) {}
  async arrayBuffer() {
    const r = await fetch(this.uri);
    if (!r.ok) throw new Error(`Could not read ${this.uri}`);
    return r.arrayBuffer();
  }
}
