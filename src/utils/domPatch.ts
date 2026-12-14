/**
 * Guards Node.prototype.removeChild and Node.prototype.insertBefore against
 * external DOM mutations (such as Chrome Auto-Translate <font> wrappers,
 * browser extensions, or third-party widget cleanups) that move a React child
 * node under a different parent and would otherwise trigger NotFoundError.
 */

export interface PatchableNodePrototype {
  removeChild: (child: Node) => Node;
  insertBefore: (newNode: Node, referenceNode: Node | null) => Node;
}

const PATCHED_FLAG = '__midoDomMutationGuardInstalled';

export function installDomMutationGuard(
  targetProto: PatchableNodePrototype | undefined = typeof Node === 'function'
    ? (Node.prototype as unknown as PatchableNodePrototype)
    : undefined
): boolean {
  if (!targetProto) return false;
  const protoRecord = targetProto as unknown as Record<string, unknown>;
  if (protoRecord[PATCHED_FLAG]) return false;

  const originalRemoveChild = targetProto.removeChild;
  const originalInsertBefore = targetProto.insertBefore;
  if (typeof originalRemoveChild !== 'function' || typeof originalInsertBefore !== 'function') {
    return false;
  }

  targetProto.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (!child) return child;
    if (child.parentNode !== this) {
      if (
        child.parentNode &&
        typeof this.contains === 'function' &&
        this.contains(child.parentNode)
      ) {
        try {
          return originalRemoveChild.call(child.parentNode, child) as T;
        } catch {
          return child;
        }
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  targetProto.insertBefore = function <T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return originalInsertBefore.call(this, newNode, null) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };

  protoRecord[PATCHED_FLAG] = true;
  return true;
}
