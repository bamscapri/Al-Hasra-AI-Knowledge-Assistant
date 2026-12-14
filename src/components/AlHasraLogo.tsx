export function AlHasraLogo({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <div
      className={`bg-white rounded-xl p-1 shadow-sm ring-1 ring-slate-200/80 flex items-center justify-center overflow-hidden ${className}`}
    >
      <img
        src="/assets/aistudio/background-removed__1__aab7e3a7.png"
        alt="Logo Resmi Yayasan Al-Hasra"
        className="w-full h-full object-contain select-none"
        draggable={false}
      />
    </div>
  );
}
