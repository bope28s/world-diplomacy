import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  title?: string;
  onClose: () => void;
  children: ReactNode;
  center?: boolean;
}

/**
 * 시트·모달 공용 껍데기.
 * v6.3: 모바일 바텀시트는 아래로 쓸어내려 닫는다(터치 스와이프, 90px 이상).
 */
export default function Modal({ title, onClose, children, center = true }: Props) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragFrom = useRef<{ y: number; x: number; active: boolean } | null>(null);
  const [dragY, setDragY] = useState(0);
  /** 마지막 끌어내린 거리 — touchend에서 상태 지연 없이 판정하려고 ref에도 둔다 */
  const dragYRef = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onTouchStart = (e: React.TouchEvent) => {
    if (center) return;
    const el = sheetRef.current;
    if (!el) return;
    // 시트 안쪽 스크롤이 맨 위일 때만 끌어내리기를 시작한다
    if (el.scrollTop > 2) return;
    const t = e.touches[0];
    dragFrom.current = { y: t.clientY, x: t.clientX, active: true };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const from = dragFrom.current;
    if (!from?.active) return;
    const t = e.touches[0];
    const dy = t.clientY - from.y;
    const dx = Math.abs(t.clientX - from.x);
    if (dy <= 0 || dx > dy) {
      dragYRef.current = 0;
      setDragY(0);
      return;
    }
    dragYRef.current = Math.min(320, dy);
    setDragY(Math.min(320, dy));
  };

  const onTouchEnd = () => {
    const from = dragFrom.current;
    dragFrom.current = null;
    if (!from?.active) return;
    const dy = dragYRef.current;
    dragYRef.current = 0;
    setDragY(0);
    if (dy >= 90) onClose();
  };

  return (
    <div
      className={`overlay ${center ? 'center' : ''}`}
      role="dialog"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className={center ? 'modal' : 'sheet'}
        style={!center && dragY ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        {!center && <div className="sheet-grip" aria-hidden />}
        {children}
      </div>
    </div>
  );
}
