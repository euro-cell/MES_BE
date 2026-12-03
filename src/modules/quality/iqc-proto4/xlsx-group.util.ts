import { child, XmlNode } from './xlsx-xml.util';

/** 앵커 상자를 1로 본 상대 위치와 크기 */
export interface RelativeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_RECT: RelativeRect = { x: 0, y: 0, w: 1, h: 1 };

const ITEMS = ['pic', 'sp', 'cxnSp', 'grpSp'];

/**
 * 그룹 도형 안의 그림과 도형을 펼친다. 자식 좌표는 그룹의 chOff/chExt 좌표계이므로
 * 앵커 상자에 대한 비율로 바꾼다. 중첩 그룹은 비율을 곱해 간다. 회전과 그룹 뒤집기는 지원하지 않는다.
 */
export function flattenGroup(group: XmlNode, rect: RelativeRect = FULL_RECT): { node: XmlNode; rect: RelativeRect }[] {
  const xfrm = child(group, 'grpSpPr/xfrm');
  const num = (node: XmlNode | undefined, name: string) => Number(node?.attrs[name] ?? 0);
  const origin = child(xfrm, 'chOff');
  const size = child(xfrm, 'chExt');
  const scaleX = num(size, 'cx') ? rect.w / num(size, 'cx') : 0;
  const scaleY = num(size, 'cy') ? rect.h / num(size, 'cy') : 0;

  return group.children
    .filter((c) => ITEMS.includes(c.name))
    .flatMap((node) => {
      const own = child(node, node.name === 'grpSp' ? 'grpSpPr/xfrm' : 'spPr/xfrm');
      const inner = {
        x: rect.x + (num(child(own, 'off'), 'x') - num(origin, 'x')) * scaleX,
        y: rect.y + (num(child(own, 'off'), 'y') - num(origin, 'y')) * scaleY,
        w: num(child(own, 'ext'), 'cx') * scaleX,
        h: num(child(own, 'ext'), 'cy') * scaleY,
      };
      return node.name === 'grpSp' ? flattenGroup(node, inner) : [{ node, rect: inner }];
    });
}
