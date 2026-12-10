import { describe, expect, test } from 'bun:test';
import { EffectChain } from '../src/chain.js';
import { createBloom, createChromaticAberration, createVignette } from '../src/effect.js';

describe('EffectChain', () => {
  test('add appends the effect to the end of the chain', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.add(createBloom('b'));
    expect(chain.length).toBe(2);
    expect(chain.all().map((e) => e.id)).toEqual(['v', 'b']);
  });

  test('get returns the stored effect object, or null when the id is absent', () => {
    const chain = new EffectChain();
    const v = createVignette('v');
    const b = createBloom('b');
    chain.add(v);
    chain.add(b);

    expect(chain.get('v')).toBe(v);
    expect(chain.get('b')).toBe(b);
    expect(chain.get('missing')).toBeNull();
    expect(new EffectChain().get('v')).toBeNull();
  });

  test('remove of a present id returns true and takes the effect out', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.add(createBloom('b'));
    expect(chain.remove('v')).toBe(true);
    expect(chain.all().map((e) => e.id)).toEqual(['b']);
  });

  test('remove of an absent id returns false and leaves the chain alone', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    expect(chain.remove('missing')).toBe(false);
    expect(chain.all().map((e) => e.id)).toEqual(['v']);
  });

  test('add rejects duplicate id', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    expect(() => chain.add(createVignette('v'))).toThrow(/duplicate id "v"/);
  });

  test('insert clamps the index', () => {
    const chain = new EffectChain();
    chain.add(createVignette('a'));
    chain.add(createBloom('b'));
    chain.insert(-5, createBloom('c'));
    chain.insert(999, createBloom('d'));
    expect(chain.all().map((e) => e.id)).toEqual(['c', 'a', 'b', 'd']);
  });

  test('insert rejects duplicate id and leaves the chain as it was', () => {
    const chain = new EffectChain();
    chain.add(createVignette('a'));
    chain.add(createBloom('b'));
    expect(() => chain.insert(0, createBloom('b'))).toThrow(/duplicate id "b"/);
    expect(chain.all().map((e) => e.id)).toEqual(['a', 'b']);
  });

  test('setEnabled toggles a named effect', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.setEnabled('v', false);
    expect(chain.get('v')?.enabled).toBe(false);
    expect(Array.from(chain.enabled())).toEqual([]);
  });

  test('setEnabled on an absent id changes nothing', () => {
    const chain = new EffectChain();
    const v = createVignette('v');
    chain.add(v);
    chain.setEnabled('missing', false);
    expect(v.enabled).toBe(true);
    expect(chain.length).toBe(1);
  });

  test('setUniforms replaces the uniforms of a same-kind effect', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.setUniforms('v', { kind: 'vignette', intensity: 0.9, radius: 0.5 });
    expect(chain.get('v')?.uniforms).toEqual({ kind: 'vignette', intensity: 0.9, radius: 0.5 });
  });

  test('setUniforms rejects a kind mismatch and keeps the old uniforms', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    expect(() => chain.setUniforms('v', { kind: 'bloom', threshold: 0.5, intensity: 1 })).toThrow(
      /cannot change kind of "v" from "vignette" to "bloom"/,
    );
    expect(chain.get('v')?.uniforms).toEqual({
      kind: 'vignette',
      intensity: 0.4,
      radius: 0.8,
      color: [0, 0, 0],
    });
  });

  test('setUniforms on an unknown id is a no-op', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v', { intensity: 0.4, radius: 0.8 }));
    chain.setUniforms('missing', { kind: 'bloom', threshold: 0.5, intensity: 1 });
    expect(chain.all()).toEqual([
      {
        id: 'v',
        enabled: true,
        uniforms: { kind: 'vignette', intensity: 0.4, radius: 0.8, color: [0, 0, 0] },
      },
    ]);
  });

  function abc(): EffectChain {
    const chain = new EffectChain();
    chain.add(createVignette('a'));
    chain.add(createBloom('b'));
    chain.add(createBloom('c'));
    return chain;
  }

  test('move reorders effects', () => {
    const chain = abc();
    chain.move('a', 2);
    expect(chain.all().map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });

  test('move toward the front', () => {
    const chain = abc();
    chain.move('c', 0);
    expect(chain.all().map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });

  test('move with an unknown id leaves the order alone', () => {
    const chain = abc();
    chain.move('missing', 0);
    expect(chain.all().map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  test('move clamps a negative index to the front', () => {
    const chain = abc();
    // -1 is the discriminating value: an unclamped splice would count from the end.
    chain.move('c', -1);
    expect(chain.all().map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });

  test('move clamps an index past the end to the back', () => {
    const chain = abc();
    chain.move('a', 999);
    expect(chain.all().map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });

  test('enabled() iterator skips disabled entries in order', () => {
    const chain = new EffectChain();
    chain.add(createVignette('a'));
    chain.add(createBloom('b'));
    chain.add(createBloom('c'));
    chain.setEnabled('b', false);
    expect(Array.from(chain.enabled()).map((e) => e.id)).toEqual(['a', 'c']);
  });

  test('clear removes everything', () => {
    const chain = new EffectChain();
    chain.add(createVignette('a'));
    chain.clear();
    expect(chain.length).toBe(0);
  });

  test('globalIntensity defaults to 1', () => {
    const chain = new EffectChain();
    expect(chain.globalIntensity).toBe(1);
  });

  test('globalIntensity clamps negatives to 0', () => {
    const chain = new EffectChain();
    chain.globalIntensity = -0.5;
    expect(chain.globalIntensity).toBe(0);
    chain.setGlobalIntensity(-10);
    expect(chain.globalIntensity).toBe(0);
  });

  test('setGlobalIntensity accepts values above 1', () => {
    const chain = new EffectChain();
    chain.setGlobalIntensity(1.5);
    expect(chain.globalIntensity).toBe(1.5);
  });

  function countFindCalls(run: () => void): number {
    const proto = Array.prototype;
    const find = proto.find;
    let calls = 0;
    proto.find = function (this: unknown[], ...args: Parameters<typeof find>) {
      calls++;
      return find.apply(this, args);
    } as typeof find;
    try {
      run();
    } finally {
      proto.find = find;
    }
    return calls;
  }

  test('get, setEnabled and setUniforms do not go through Array.prototype.find', () => {
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.add(createChromaticAberration('chrom', { amount: 0.01 }));

    const calls = countFindCalls(() => {
      chain.get('chrom');
      chain.get('missing');
      chain.setEnabled('chrom', false);
      chain.setUniforms('chrom', { kind: 'chromatic-aberration', amount: 0.02 });
    });

    expect(calls).toBe(0);
    expect(chain.get('chrom')?.enabled).toBe(false);
  });
});
