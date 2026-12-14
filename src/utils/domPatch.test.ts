import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomMutationGuard, PatchableNodePrototype } from './domPatch';

interface FakeNode {
  id: string;
  parentNode: FakeNode | null;
  children: FakeNode[];
  contains: (target: FakeNode | null) => boolean;
}

function makeFakeNode(id: string): FakeNode {
  const node: FakeNode = {
    id,
    parentNode: null,
    children: [],
    contains(target: FakeNode | null): boolean {
      if (!target) return false;
      if (target === node) return true;
      return node.children.some((c) => c.contains(target));
    },
  };
  return node;
}

test('installDomMutationGuard prevents removeChild/insertBefore NotFoundError when node is wrapped externally', () => {
  const proto: PatchableNodePrototype = {
    removeChild(this: unknown, child: unknown) {
      const parent = this as FakeNode;
      const target = child as FakeNode;
      const idx = parent.children.indexOf(target);
      if (idx === -1) {
        throw new Error("Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.");
      }
      parent.children.splice(idx, 1);
      target.parentNode = null;
      return child as Node;
    },
    insertBefore(this: unknown, newNode: unknown, refNode: unknown) {
      const parent = this as FakeNode;
      const incoming = newNode as FakeNode;
      const ref = refNode as FakeNode | null;
      if (ref && ref.parentNode !== parent) {
        throw new Error("Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.");
      }
      incoming.parentNode = parent;
      if (!ref) {
        parent.children.push(incoming);
      } else {
        const idx = parent.children.indexOf(ref);
        parent.children.splice(idx, 0, incoming);
      }
      return newNode as Node;
    },
  };

  assert.equal(installDomMutationGuard(proto), true);
  assert.equal(installDomMutationGuard(proto), false); // idempotent

  // Case 1: Chrome Translate wraps a text node inside <font> inside the React container
  const container = makeFakeNode('div');
  const fontWrapper = makeFakeNode('font');
  const textChild = makeFakeNode('text');
  fontWrapper.parentNode = container;
  container.children.push(fontWrapper);
  textChild.parentNode = fontWrapper;
  fontWrapper.children.push(textChild);

  Object.assign(container, proto);
  Object.assign(fontWrapper, proto);

  // Calling container.removeChild(textChild) should NOT throw NotFoundError and should clean textChild
  assert.doesNotThrow(() => {
    (container as unknown as Node).removeChild(textChild as unknown as Node);
  });
  assert.equal(fontWrapper.children.length, 0);

  // Case 2: Node already detached from DOM completely
  const detached = makeFakeNode('detached');
  assert.doesNotThrow(() => {
    (container as unknown as Node).removeChild(detached as unknown as Node);
  });

  // Case 3: insertBefore with a moved reference node appends cleanly instead of throwing
  const newNode = makeFakeNode('span');
  assert.doesNotThrow(() => {
    (container as unknown as Node).insertBefore(
      newNode as unknown as Node,
      detached as unknown as Node
    );
  });
  assert.equal(container.children.includes(newNode), true);
});
