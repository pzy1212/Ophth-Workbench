import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Capsule } from "./capsule";

const options = [{ value: "all", label: "全部", sub: "3" }, { value: "open", label: "进行中", sub: "1" }, { value: "done", label: "已完成", sub: "2" }] as const;
type Value = (typeof options)[number]["value"];

function Harness({ onChange, always = false, onStep }: { onChange?: (value: Value) => void; always?: boolean; onStep?: (direction: -1 | 1) => void }) {
  const [value, setValue] = useState<Value>("all");
  const current = options.find((option) => option.value === value)!;
  return (
    <>
      <Capsule
        label="合成筛选"
        value={value}
        options={options}
        always={always}
        face={{ title: current.label, sub: `${current.sub} 项` }}
        onChange={(next) => { onChange?.(next); setValue(next); }}
        step={onStep ? { prevLabel: "上一段", nextLabel: "下一段", canPrev: true, canNext: false, onStep } : undefined}
      />
      <input aria-label="页面其他输入" />
    </>
  );
}

const flush = () => act(async () => {});

afterEach(cleanup);

describe("Capsule", () => {
  it("keeps collapsed options out of the accessibility tree and names the face with its current value", () => {
    render(<Harness />);
    const group = within(screen.getByRole("group", { name: "合成筛选" }));
    const main = group.getByRole("button", { name: "合成筛选：全部 3 项" });
    expect(main).toHaveAttribute("aria-expanded", "false");
    expect(main).toHaveAttribute("aria-haspopup", "listbox");
    expect(group.queryByRole("listbox")).not.toBeInTheDocument();
    expect(group.getByRole("listbox", { hidden: true })).toHaveAttribute("aria-hidden", "true");
  });

  it("chooses an option, reports it once and returns focus to the capsule", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const group = within(screen.getByRole("group", { name: "合成筛选" }));
    fireEvent.click(group.getByRole("button", { name: /^合成筛选：/ }));
    expect(group.getByRole("button", { name: /^合成筛选：/ })).toHaveAttribute("aria-expanded", "true");
    expect(group.getAllByRole("option").map((option) => option.getAttribute("aria-label"))).toEqual(["全部 3", "进行中 1", "已完成 2"]);
    expect(group.getByRole("option", { name: "全部 3" })).toHaveAttribute("aria-selected", "true");
    const done = group.getByRole("option", { name: "已完成 2" });
    done.focus();
    fireEvent.click(done);
    await flush();
    expect(onChange).toHaveBeenCalledExactlyOnceWith("done");
    const main = group.getByRole("button", { name: "合成筛选：已完成 2 项" });
    expect(main).toHaveAttribute("aria-expanded", "false");
    expect(main).toHaveFocus();
  });

  it("does not report re-choosing the current value unless asked to", async () => {
    const onChange = vi.fn();
    const view = render(<Harness onChange={onChange} />);
    const pickCurrent = async () => {
      const group = within(screen.getByRole("group", { name: "合成筛选" }));
      fireEvent.click(group.getByRole("button", { name: /^合成筛选：/ }));
      fireEvent.click(group.getByRole("option", { name: "全部 3" }));
      await flush();
    };
    await pickCurrent();
    expect(onChange).not.toHaveBeenCalled();
    view.unmount();
    render(<Harness onChange={onChange} always />);
    await pickCurrent();
    expect(onChange).toHaveBeenCalledExactlyOnceWith("all");
  });

  it("closes with Escape, and an outside click leaves focus where the user put it", async () => {
    render(<Harness />);
    const group = within(screen.getByRole("group", { name: "合成筛选" }));
    const main = group.getByRole("button", { name: /^合成筛选：/ });
    fireEvent.click(main);
    const option = group.getByRole("option", { name: "进行中 1" });
    option.focus();
    fireEvent.keyDown(option, { key: "Escape" });
    await flush();
    expect(main).toHaveAttribute("aria-expanded", "false");
    expect(main).toHaveFocus();

    fireEvent.click(main);
    const other = screen.getByRole("textbox", { name: "页面其他输入" });
    fireEvent.pointerDown(other);
    other.focus();
    await flush();
    expect(main).toHaveAttribute("aria-expanded", "false");
    expect(other).toHaveFocus();
  });

  it("reopens when clicked again while the previous choice is still closing", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const group = within(screen.getByRole("group", { name: "合成筛选" }));
    fireEvent.click(group.getByRole("button", { name: /^合成筛选：/ }));
    fireEvent.click(group.getByRole("option", { name: "进行中 1" }));
    // 收起的动画回调还没跑完，马上再点一次胶囊。
    fireEvent.click(group.getByRole("button", { name: /^合成筛选：/ }));
    await flush();
    const main = group.getByRole("button", { name: "合成筛选：进行中 1 项" });
    expect(main).toHaveAttribute("aria-expanded", "true");
    expect(group.getByRole("listbox")).toBeInTheDocument();
    fireEvent.click(group.getByRole("option", { name: "已完成 2" }));
    await flush();
    expect(onChange.mock.calls).toEqual([["open"], ["done"]]);
    expect(group.getByRole("button", { name: "合成筛选：已完成 2 项" })).toHaveAttribute("aria-expanded", "false");
  });

  it("steps to neighbouring ranges and disables an unavailable direction", () => {
    const onStep = vi.fn();
    render(<Harness onStep={onStep} />);
    const group = within(screen.getByRole("group", { name: "合成筛选" }));
    fireEvent.click(group.getByRole("button", { name: "上一段" }));
    expect(onStep).toHaveBeenCalledExactlyOnceWith(-1);
    expect(group.getByRole("button", { name: "下一段" })).toBeDisabled();
  });
});
