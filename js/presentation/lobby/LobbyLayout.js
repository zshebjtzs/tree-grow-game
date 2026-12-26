/** Responsive presentation layout for the lobby topology. Coordinates remain normalized in the model. */
export class LobbyLayout {
  constructor(width = 1, height = 1) { this.resize(width, height); }
  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const ratio = this.width / this.height;
    if (this.width <= 760) {
      this.region = { left: this.width * 0.055, right: this.width * 0.945, top: this.height * 0.075, bottom: this.height * 0.49 };
    } else {
      const rightSafe = ratio < 1.35 ? 0.49 : ratio < 1.65 ? 0.53 : 0.57;
      this.region = { left: this.width * 0.045, right: this.width * rightSafe, top: this.height * 0.105, bottom: this.height * 0.88 };
    }
    if(this.safeBounds){const b=this.safeBounds,left=Math.max(0,b.left),right=Math.min(this.width,b.right),top=Math.max(0,b.top),bottom=Math.min(this.height,b.bottom);if(right-left>=40&&bottom-top>=40)this.region={left,right,top,bottom};}
    this.scale = Math.min(this.region.right - this.region.left, this.region.bottom - this.region.top);
    this.offsetX = (this.region.left + this.region.right - this.scale) / 2;
    this.offsetY = (this.region.top + this.region.bottom - this.scale) / 2;
    return this;
  }
  setSafeBounds(bounds){this.safeBounds=bounds?{...bounds}:null;return this.resize(this.width,this.height);}
  point(node) { return { x: this.offsetX + node.x * this.scale, y: this.offsetY + node.y * this.scale }; }
  normalized(point) { return { x: (point.x - this.offsetX) / this.scale, y: (point.y - this.offsetY) / this.scale }; }
  contains(point) { return point.x >= this.region.left && point.x <= this.region.right && point.y >= this.region.top && point.y <= this.region.bottom; }
}
