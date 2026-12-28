/** The shot seen from the side: the ground, the trees and the ball's flight over them. */
export interface SideView {
  /** Every couple of metres from the ball. */
  ground: { alongM: number; heightM: number; treeM: number }[];
  flight: [alongM: number, heightM: number][];
  apex: { alongM: number; heightM: number };
  landing: { alongM: number; heightM: number; deg: number };
  targetM: number;
}
