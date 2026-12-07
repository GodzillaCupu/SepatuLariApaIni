import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  stateSlots: [] as unknown[],
  hookIndex: 0,
  useRealUseState: false,
  MockImage: vi.fn((props: Record<string, unknown>) => {
    const { fill: _fill, priority: _priority, unoptimized: _unoptimized, ...imgProps } = props;
    return React.createElement("img", imgProps);
  }),
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  const mockUseState = <T,>(initial: T | (() => T)) => {
    if (mocks.useRealUseState) return actual.useState(initial);
    const idx = mocks.hookIndex++;
    if (!(idx in mocks.stateSlots)) {
      mocks.stateSlots[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      mocks.stateSlots[idx] =
        typeof next === "function" ? (next as (prev: T) => T)(mocks.stateSlots[idx] as T) : next;
    };
    return [mocks.stateSlots[idx] as T, setState] as const;
  };
  return {
    ...actual,
    default: { ...actual, useState: mockUseState },
    useState: mockUseState,
  };
});

vi.mock("next/image", () => ({
  default: mocks.MockImage,
}));

import { ShoeImage } from "../ShoeImage";

const URL_A = "https://cdn.runrepeat.com/storage/gallery/product_primary/40234/asics-novablast-4-720.jpg";
const URL_B = "https://cdn.runrepeat.com/storage/gallery/product_primary/40235/nike-pegasus-41-720.jpg";

function renderShoeImage(props: React.ComponentProps<typeof ShoeImage>) {
  mocks.hookIndex = 0;
  return ShoeImage(props);
}

describe("ShoeImage", () => {
  beforeEach(() => {
    mocks.stateSlots.length = 0;
    mocks.hookIndex = 0;
    mocks.useRealUseState = false;
    mocks.MockImage.mockClear();
  });

  it("merender gambar cdn.runrepeat.com dengan unoptimized & referrerPolicy=no-referrer", () => {
    const tree = renderShoeImage({
      src: URL_A,
      alt: "ASICS Novablast 4",
      sizes: "48px",
      className: "w-12 h-12",
      imageClassName: "p-1",
    });

    const child = tree.props.children as React.ReactElement;
    expect(child.type).toBe(mocks.MockImage);
    expect(child.key).toBe(URL_A);
    expect(child.props.src).toBe(URL_A);
    expect(child.props.alt).toBe("ASICS Novablast 4");
    expect(child.props.sizes).toBe("48px");
    expect(child.props.fill).toBe(true);
    expect(child.props.unoptimized).toBe(true);
    expect(child.props.referrerPolicy).toBe("no-referrer");
    expect(child.props.className).toContain("object-contain");
    expect(child.props.className).toContain("p-1");
  });

  it("merender fallback ikon bila src kosong, null, undefined, atau spasi saja", () => {
    for (const emptySrc of [null, undefined, "", "   "]) {
      mocks.stateSlots.length = 0;
      const tree = renderShoeImage({ src: emptySrc, alt: "Sepatu", sizes: "48px" });
      const child = tree.props.children as React.ReactElement;
      expect(child.props["data-testid"]).toBe("shoe-image-fallback");
    }
  });

  it("menampilkan fallback saat onError dan otomatis reset saat prop src berubah", () => {
    // 1. Render awal URL_A berhasil menampilkan Image
    const first = renderShoeImage({ src: URL_A, alt: "Sepatu A", sizes: "48px" });
    const imgA = first.props.children as React.ReactElement;
    expect(imgA.type).toBe(mocks.MockImage);

    // 2. Simulasikan gagal muat pada URL_A
    imgA.props.onError();
    const afterError = renderShoeImage({ src: URL_A, alt: "Sepatu A", sizes: "48px" });
    expect((afterError.props.children as React.ReactElement).props["data-testid"]).toBe(
      "shoe-image-fallback"
    );

    // 3. Ganti ke URL_B pada instance yang sama → langsung render Image URL_B tanpa flash fallback
    const switched = renderShoeImage({ src: URL_B, alt: "Sepatu B", sizes: "48px" });
    const imgB = switched.props.children as React.ReactElement;
    expect(imgB.type).toBe(mocks.MockImage);
    expect(imgB.props.src).toBe(URL_B);
    expect(imgB.key).toBe(URL_B);

    // 4. Kembali ke URL_A → state gagal sudah dibersihkan sehingga dicoba muat lagi
    const backToA = renderShoeImage({ src: URL_A, alt: "Sepatu A", sizes: "48px" });
    const retryA = backToA.props.children as React.ReactElement;
    expect(retryA.type).toBe(mocks.MockImage);
    expect(retryA.props.src).toBe(URL_A);
  });

  it("merender markup HTML yang benar lewat renderToStaticMarkup", () => {
    mocks.useRealUseState = true;
    const htmlWithImg = renderToStaticMarkup(
      React.createElement(ShoeImage, {
        src: URL_A,
        alt: "ASICS Novablast 4",
        sizes: "64px",
        className: "w-16 h-16",
      })
    );
    expect(htmlWithImg).toContain(`src="${URL_A}"`);
    expect(htmlWithImg).toMatch(/referrerpolicy="no-referrer"/i);
    expect(htmlWithImg).toContain("p-2");

    const htmlFallback = renderToStaticMarkup(
      React.createElement(ShoeImage, {
        src: null,
        alt: "Kosong",
        sizes: "48px",
      })
    );
    expect(htmlFallback).toContain('data-testid="shoe-image-fallback"');
    expect(htmlFallback).not.toContain("<img");
  });
});
