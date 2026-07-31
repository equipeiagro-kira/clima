import Image from "next/image";

export function ExaAgroMark() {
  return (
    <a className="brand-mark" href="#topo" aria-label="Excelência Consultoria — início">
      <span className="brand-mark__logo-frame">
        <Image
          className="brand-mark__logo"
          src="/brand/excelencia-logo.png"
          alt="Excelência Consultoria"
          width={500}
          height={500}
          priority
        />
      </span>
    </a>
  );
}

export function RubisckMark() {
  return (
    <div className="rubisck-mark">
      <span className="rubisck-mark__icon-shell">
        <Image
          className="rubisck-mark__icon"
          src="/brand/rubisck-app-icon-192.png"
          alt=""
          width={192}
          height={192}
        />
      </span>
      <span className="rubisck-mark__copy">
        <strong>RUBISCK</strong>
        <small>Agentes Agrícolas Autônomos</small>
      </span>
    </div>
  );
}
