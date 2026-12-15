import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import { cn } from "../../lib/utils";

const VianneyEmblem3DCanvas = lazy(() => import("./VianneyEmblem3DCanvas"));

export interface VianneyEmblem3DProps {
  /** Mantido por retrocompatibilidade; o emblema agora é sempre 3D interativo. */
  mode?: "loading" | "interactive";
  size?: number;
  className?: string;
  title?: string;
}

const EMBLEM_FALLBACK_SRC = "/vianney-emblem-3d.png";

let cachedWebGLSupport: boolean | null = null;

function isWebGLSupported(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("experimental-webgl");

    if (!gl) {
      cachedWebGLSupport = false;
      return false;
    }

    const loseExt = (gl as WebGLRenderingContext).getExtension?.(
      "WEBGL_lose_context",
    );
    loseExt?.loseContext();

    cachedWebGLSupport = true;
    return true;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

interface EmblemFallbackProps {
  size: number;
  className?: string;
  title?: string;
}

function EmblemFallback({ size, className, title }: EmblemFallbackProps) {
  const imgSize = Math.round(size * 0.78);
  return (
    <div
      title={title}
      className={cn(
        "relative inline-flex items-center justify-center select-none",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <img
        src={EMBLEM_FALLBACK_SRC}
        alt="Emblema Vianney"
        width={imgSize}
        height={imgSize}
        draggable={false}
        className="block object-contain drop-shadow-[0_3px_8px_rgba(10,16,51,0.07)]"
        style={{ width: imgSize, height: imgSize }}
      />
    </div>
  );
}

interface ErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class EmblemErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export function VianneyEmblem3D({
  size = 140,
  className,
  title,
}: VianneyEmblem3DProps) {
  const [webglFailed, setWebglFailed] = useState(() => !isWebGLSupported());

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const fallback = (
    <EmblemFallback size={size} className={className} title={title} />
  );

  if (webglFailed) {
    return fallback;
  }

  return (
    <EmblemErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <VianneyEmblem3DCanvas
          size={size}
          className={className}
          title={title}
          onError={handleWebGLError}
        />
      </Suspense>
    </EmblemErrorBoundary>
  );
}
