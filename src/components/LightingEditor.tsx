import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";

export interface LightingSettings {
  lightX: number;
  lightY: number;
  angle: number;
  lightType: 'directional' | 'spot' | 'point';
  coneAngle: number;
  intensity: number;
  exposure?: number;
}

export interface LightSource extends LightingSettings {
  id: string;
  name: string;
}

export interface RegionSelection {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface LightingEditorProps {
  imageUrl: string;
  lightSources: LightSource[];
  activeLightId: string;
  onLightSourcesChange: (sources: LightSource[]) => void;
  onActiveLightChange: (id: string) => void;
  regionSelectMode?: boolean;
  onRegionSelected?: (region: RegionSelection) => void;
}

const LIGHT_COLORS = [
  { fill: 'rgba(255, 200, 0, 0.3)', stroke: 'rgba(255, 200, 0, 0.8)', name: 'Yellow' },
  { fill: 'rgba(255, 120, 0, 0.3)', stroke: 'rgba(255, 120, 0, 0.8)', name: 'Orange' },
  { fill: 'rgba(100, 200, 255, 0.3)', stroke: 'rgba(100, 200, 255, 0.8)', name: 'Blue' },
  { fill: 'rgba(200, 100, 255, 0.3)', stroke: 'rgba(200, 100, 255, 0.8)', name: 'Purple' },
  { fill: 'rgba(0, 255, 150, 0.3)', stroke: 'rgba(0, 255, 150, 0.8)', name: 'Green' },
];

export const LightingEditor = ({ 
  imageUrl, 
  lightSources, 
  activeLightId, 
  onLightSourcesChange, 
  onActiveLightChange,
  regionSelectMode = false,
  onRegionSelected,
}: LightingEditorProps) => {
  const [showDebug, setShowDebug] = useState(false);
  const [isDraggingPosition, setIsDraggingPosition] = useState(false);
  const [isDraggingDirection, setIsDraggingDirection] = useState(false);
  const [regionStart, setRegionStart] = useState<{ x: number; y: number } | null>(null);
  const [regionEnd, setRegionEnd] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingRegion, setIsDraggingRegion] = useState(false);
  const [imageBounds, setImageBounds] = useState<{
    width: number;
    height: number;
    left: number;
    top: number;
  } | null>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  // Track actual rendered image bounds
  useEffect(() => {
    const updateImageBounds = () => {
      if (imageRef.current && imageContainerRef.current) {
        const imgEl = imageRef.current;
        const elRect = imgEl.getBoundingClientRect();
        const containerRect = imageContainerRef.current.getBoundingClientRect();

        if (elRect.width > 0 && elRect.height > 0) {
          const styles = window.getComputedStyle(imgEl);
          const borderLeft = parseFloat(styles.borderLeftWidth || '0') || 0;
          const borderRight = parseFloat(styles.borderRightWidth || '0') || 0;
          const borderTop = parseFloat(styles.borderTopWidth || '0') || 0;
          const borderBottom = parseFloat(styles.borderBottomWidth || '0') || 0;

          const contentW = elRect.width - borderLeft - borderRight;
          const contentH = elRect.height - borderTop - borderBottom;

          const naturalW = imgEl.naturalWidth || contentW;
          const naturalH = imgEl.naturalHeight || contentH;

          if (naturalW > 0 && naturalH > 0 && contentW > 0 && contentH > 0) {
            const scale = Math.min(contentW / naturalW, contentH / naturalH);
            const displayW = naturalW * scale;
            const displayH = naturalH * scale;

            const offsetX = (contentW - displayW) / 2;
            const offsetY = (contentH - displayH) / 2;

            setImageBounds({
              width: displayW,
              height: displayH,
              left: elRect.left - containerRect.left + borderLeft + offsetX,
              top: elRect.top - containerRect.top + borderTop + offsetY
            });
          }
        }
      }
    };

    const timer = setTimeout(updateImageBounds, 0);
    const img = imageRef.current;
    if (img) img.addEventListener('load', updateImageBounds);
    window.addEventListener('resize', updateImageBounds);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateImageBounds);
      if (img) img.removeEventListener('load', updateImageBounds);
    };
  }, [imageUrl]);

  const handleMouseDown = (e: React.MouseEvent, type: 'position' | 'direction') => {
    e.preventDefault();
    if (type === 'position') setIsDraggingPosition(true);
    else setIsDraggingDirection(true);
  };

  const getNormalizedCoords = (e: React.MouseEvent) => {
    if (!imageContainerRef.current || !imageBounds) return null;
    const containerRect = imageContainerRef.current.getBoundingClientRect();
    const displayedRect = {
      left: containerRect.left + imageBounds.left,
      top: containerRect.top + imageBounds.top,
      width: imageBounds.width,
      height: imageBounds.height,
    };
    const x = Math.max(0, Math.min(1, (e.clientX - displayedRect.left) / displayedRect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - displayedRect.top) / displayedRect.height));
    return { x, y, displayedRect };
  };

  const handleContainerMouseDown = (e: React.MouseEvent) => {
    if (regionSelectMode) {
      e.preventDefault();
      const coords = getNormalizedCoords(e);
      if (coords) {
        setRegionStart({ x: coords.x, y: coords.y });
        setRegionEnd({ x: coords.x, y: coords.y });
        setIsDraggingRegion(true);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    // Region selection mode
    if (regionSelectMode && isDraggingRegion) {
      const coords = getNormalizedCoords(e);
      if (coords) setRegionEnd({ x: coords.x, y: coords.y });
      return;
    }

    if (!imageContainerRef.current || !imageBounds) return;
    const activeLight = lightSources.find(l => l.id === activeLightId);
    if (!activeLight) return;

    const containerRect = imageContainerRef.current.getBoundingClientRect();
    const displayedRect = {
      left: containerRect.left + imageBounds.left,
      top: containerRect.top + imageBounds.top,
      width: imageBounds.width,
      height: imageBounds.height,
      right: containerRect.left + imageBounds.left + imageBounds.width,
      bottom: containerRect.top + imageBounds.top + imageBounds.height
    };

    const isWithinImage =
      e.clientX >= displayedRect.left && e.clientX <= displayedRect.right &&
      e.clientY >= displayedRect.top && e.clientY <= displayedRect.bottom;

    if (!isWithinImage && !isDraggingPosition && !isDraggingDirection) return;

    const x = Math.max(0, Math.min(1, (e.clientX - displayedRect.left) / displayedRect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - displayedRect.top) / displayedRect.height));

    if (isDraggingPosition) {
      onLightSourcesChange(lightSources.map(light =>
        light.id === activeLightId ? { ...light, lightX: x, lightY: y } : light
      ));
    } else if (isDraggingDirection) {
      const centerX = displayedRect.left + (activeLight.lightX * displayedRect.width);
      const centerY = displayedRect.top + (activeLight.lightY * displayedRect.height);
      const angle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * (180 / Math.PI);

      const dx = e.clientX - centerX;
      const dy = e.clientY - centerY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      const minDistance = 30;
      const maxDistance = 150;
      const intensity = Math.max(20, Math.min(100,
        20 + ((distance - minDistance) / (maxDistance - minDistance)) * 80
      ));

      onLightSourcesChange(lightSources.map(light =>
        light.id === activeLightId ? {
          ...light,
          angle: (angle + 360) % 360,
          intensity: Math.round(intensity / 5) * 5
        } : light
      ));
    }
  };

  const handleMouseUp = () => {
    if (regionSelectMode && isDraggingRegion && regionStart && regionEnd) {
      const x1 = Math.min(regionStart.x, regionEnd.x);
      const y1 = Math.min(regionStart.y, regionEnd.y);
      const x2 = Math.max(regionStart.x, regionEnd.x);
      const y2 = Math.max(regionStart.y, regionEnd.y);
      // Only fire if region is meaningful (not just a click)
      if (Math.abs(x2 - x1) > 0.02 && Math.abs(y2 - y1) > 0.02) {
        onRegionSelected?.({ x1, y1, x2, y2 });
      }
      setRegionStart(null);
      setRegionEnd(null);
      setIsDraggingRegion(false);
    }
    setIsDraggingPosition(false);
    setIsDraggingDirection(false);
  };

  const getPositionDescription = (x: number, y: number): string => {
    const posX = x < 0.33 ? 'left side' : x > 0.66 ? 'right side' : 'center';
    const posY = y < 0.33 ? 'top' : y > 0.66 ? 'bottom' : 'middle';
    return `${posY} ${posX}`;
  };

  const getDirectionDescription = (angle: number): string => {
    // Screen-space: 0°=right, 90°=down, 180°=left, 270°=up (clockwise, Y-down)
    // Arrow points where light shines; describe where it comes FROM
    if (angle >= 337.5 || angle < 22.5) return 'from the left side, shining right';
    if (angle >= 22.5 && angle < 67.5) return 'from the upper-left corner';
    if (angle >= 67.5 && angle < 112.5) return 'from the top, shining down';
    if (angle >= 112.5 && angle < 157.5) return 'from the upper-right corner';
    if (angle >= 157.5 && angle < 202.5) return 'from the right side, shining left';
    if (angle >= 202.5 && angle < 247.5) return 'from the lower-right corner';
    if (angle >= 247.5 && angle < 292.5) return 'from the bottom, shining up';
    return 'from the lower-left corner';
  };

  const getIntensityDescription = (intensity: number): string => {
    if (intensity > 80) return 'very bright and powerful';
    if (intensity > 60) return 'bright and strong';
    if (intensity > 40) return 'moderate brightness';
    if (intensity > 20) return 'soft and subtle';
    return 'dim and gentle';
  };

  const generateDebugPrompt = (light: LightSource): string => {
    const position = getPositionDescription(light.lightX, light.lightY);
    const direction = getDirectionDescription(light.angle);
    const intensityDesc = getIntensityDescription(light.intensity);

    if (light.lightType === 'directional') {
      return `DIRECTIONAL: Light coming ${direction}. ${intensityDesc}.`;
    }
    if (light.lightType === 'spot') {
      const coneDesc = light.coneAngle < 30 ? 'narrow beam' : light.coneAngle < 60 ? 'medium beam' : 'wide beam';
      return `SPOTLIGHT: At ${position}. Aimed ${direction}. ${coneDesc} (${light.coneAngle}°). ${intensityDesc}.`;
    }
    return `POINT LIGHT: At ${position}. Radiates in all directions. ${intensityDesc}.`;
  };

  const activeLight = lightSources.find(l => l.id === activeLightId);

  return (
    <div
      ref={imageContainerRef}
      className={`relative select-none flex items-center justify-center ${regionSelectMode ? 'cursor-crosshair' : 'cursor-crosshair'}`}
      onMouseDown={handleContainerMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Region select mode banner */}
      {regionSelectMode && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium shadow-lg">
          Draw a rectangle around the area to illuminate
        </div>
      )}
      {showDebug && activeLight && (
        <div className="absolute top-4 left-4 z-10 bg-background/95 backdrop-blur border border-border rounded-lg p-4 max-w-md shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-sm">Debug: Lighting Prompt</h3>
            <Button variant="ghost" size="sm" onClick={() => setShowDebug(false)} className="h-6 w-6 p-0">×</Button>
          </div>
          <div className="text-xs space-y-1 text-muted-foreground">
            <div><strong>Type:</strong> {activeLight.lightType}</div>
            <div><strong>Position:</strong> {Math.round(activeLight.lightX * 100)}%, {Math.round(activeLight.lightY * 100)}%</div>
            <div><strong>Angle:</strong> {Math.round(activeLight.angle)}°</div>
            {activeLight.lightType === 'spot' && <div><strong>Cone:</strong> {activeLight.coneAngle}°</div>}
            <div><strong>Intensity:</strong> {activeLight.intensity}</div>
            <div className="pt-2 border-t border-border mt-2">
              <strong>Prompt:</strong>
              <p className="mt-1 text-xs">{generateDebugPrompt(activeLight)}</p>
            </div>
          </div>
        </div>
      )}
      {showDebug && !activeLight && (
        <div className="absolute top-4 left-4 z-10 bg-background/95 backdrop-blur border border-border rounded-lg p-3 max-w-md shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">No light gizmos active</span>
            <Button variant="ghost" size="sm" onClick={() => setShowDebug(false)} className="h-6 w-6 p-0">×</Button>
          </div>
        </div>
      )}
      <img
        ref={imageRef}
        src={imageUrl}
        alt="Image for lighting"
        className="select-none pointer-events-none max-w-full h-auto"
        style={{
          maxHeight: 'calc(100vh - 200px)',
          maxWidth: '100%',
          filter: `brightness(${1 + (lightSources[0]?.exposure ?? 0) / 80}) contrast(${1 + (lightSources[0]?.exposure ?? 0) / 200})`,
        }}
        draggable={false}
        onLoad={() => {
          if (imageRef.current && imageContainerRef.current) {
            const imgEl = imageRef.current;
            const elRect = imgEl.getBoundingClientRect();
            const containerRect = imageContainerRef.current.getBoundingClientRect();
            const styles = window.getComputedStyle(imgEl);
            const borderLeft = parseFloat(styles.borderLeftWidth || '0') || 0;
            const borderRight = parseFloat(styles.borderRightWidth || '0') || 0;
            const borderTop = parseFloat(styles.borderTopWidth || '0') || 0;
            const borderBottom = parseFloat(styles.borderBottomWidth || '0') || 0;
            const contentW = elRect.width - borderLeft - borderRight;
            const contentH = elRect.height - borderTop - borderBottom;
            const naturalW = imgEl.naturalWidth || contentW;
            const naturalH = imgEl.naturalHeight || contentH;
            if (naturalW > 0 && naturalH > 0 && contentW > 0 && contentH > 0) {
              const scale = Math.min(contentW / naturalW, contentH / naturalH);
              const displayW = naturalW * scale;
              const displayH = naturalH * scale;
              const offsetX = (contentW - displayW) / 2;
              const offsetY = (contentH - displayH) / 2;
              setImageBounds({
                width: displayW,
                height: displayH,
                left: elRect.left - containerRect.left + borderLeft + offsetX,
                top: elRect.top - containerRect.top + borderTop + offsetY
              });
            }
          }
        }}
      />

      {imageBounds && (
        <svg
          className="absolute pointer-events-none"
          style={{
            left: imageBounds.left,
            top: imageBounds.top,
            width: imageBounds.width,
            height: imageBounds.height,
            mixBlendMode: 'normal'
          }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          

          {lightSources.map((light, index) => {
            const isActive = light.id === activeLightId;
            const colorScheme = LIGHT_COLORS[index % LIGHT_COLORS.length];
            const opacity = isActive ? 1 : 0.4;

            const lx = light.lightX * 100;
            const ly = light.lightY * 100;

            const circleR = light.lightType === 'point'
              ? 4 + ((light.intensity - 20) / 80) * 6
              : 0;

            const arrowLen = 10 + ((light.intensity - 20) / 80) * 35;
            const aRad = light.angle * Math.PI / 180;
            const aEndX = lx + Math.cos(aRad) * arrowLen;
            const aEndY = ly + Math.sin(aRad) * arrowLen;

            return (
              <g key={light.id} opacity={opacity}>
                {/* Circle at origin */}
                <circle
                  cx={lx} cy={ly}
                  r={light.lightType === 'point' ? circleR : 3}
                  fill={colorScheme.fill} stroke={colorScheme.stroke} strokeWidth="0.3"
                  className={isActive ? "pointer-events-auto cursor-move" : "pointer-events-auto cursor-pointer"}
                  onMouseDown={(e) => {
                    if (isActive) handleMouseDown(e as any, 'position');
                    else onActiveLightChange(light.id);
                  }}
                />

                {light.lightType !== 'point' && (
                  <>
                    <line x1={lx} y1={ly} x2={aEndX} y2={aEndY}
                      stroke={colorScheme.stroke} strokeWidth="0.8"
                      markerEnd={`url(#arrowhead-${index})`}
                    />
                    {/* Glow effect on line */}
                    <line x1={lx} y1={ly} x2={aEndX} y2={aEndY}
                      stroke={colorScheme.fill} strokeWidth="2" opacity="0.4"
                    />
                    {/* Invisible wider hit area for dragging the arrow tip */}
                    <circle cx={aEndX} cy={aEndY} r="3" fill="transparent"
                      className={isActive ? "pointer-events-auto cursor-grab" : "pointer-events-auto cursor-pointer"}
                      onMouseDown={(e) => {
                        if (isActive) handleMouseDown(e as any, 'direction');
                        else onActiveLightChange(light.id);
                      }}
                    />
                  </>
                )}

                {light.lightType === 'spot' && (
                  <path
                    d={`M ${lx} ${ly} 
                        L ${lx + Math.cos((light.angle - light.coneAngle) * Math.PI / 180) * 25} ${ly + Math.sin((light.angle - light.coneAngle) * Math.PI / 180) * 25}
                        A 25 25 0 0 1 ${lx + Math.cos((light.angle + light.coneAngle) * Math.PI / 180) * 25} ${ly + Math.sin((light.angle + light.coneAngle) * Math.PI / 180) * 25}
                        Z`}
                    fill={colorScheme.fill} stroke={colorScheme.stroke} strokeWidth="0.3" opacity="0.5"
                  />
                )}
              </g>
            );
          })}

          {/* Region selection rectangle */}
          {regionSelectMode && regionStart && regionEnd && (
            <rect
              x={Math.min(regionStart.x, regionEnd.x) * 100}
              y={Math.min(regionStart.y, regionEnd.y) * 100}
              width={Math.abs(regionEnd.x - regionStart.x) * 100}
              height={Math.abs(regionEnd.y - regionStart.y) * 100}
              fill="rgba(59, 130, 246, 0.15)"
              stroke="rgba(59, 130, 246, 0.8)"
              strokeWidth="0.5"
              strokeDasharray="2 1"
            />
          )}

          <defs>
            {lightSources.map((_, index) => (
              <marker key={index} id={`arrowhead-${index}`} markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                <polygon points="0 0, 6 3, 0 6" fill={LIGHT_COLORS[index % LIGHT_COLORS.length].stroke} />
              </marker>
            ))}
          </defs>
        </svg>
      )}
    </div>
  );
};
