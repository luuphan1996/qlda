import { useEffect, useRef, type ReactNode, type RefObject } from "react";

// Lớp nổi đặt tuyệt đối trong phần tử cha có position:relative. Đóng khi bấm
// ra ngoài (trừ nút mở) hoặc nhấn Esc.
export function Popover({
  anchor,
  onClose,
  className = "",
  children,
}: {
  anchor?: RefObject<HTMLElement | null>;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (event: MouseEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || anchor?.current?.contains(target)) return;
      onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose, anchor]);
  return (
    <div ref={box} className={`wc-popover ${className}`} role="dialog">
      {children}
    </div>
  );
}
