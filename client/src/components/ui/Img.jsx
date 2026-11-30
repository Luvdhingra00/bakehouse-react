// Small replacement for next/image: supports the `fill` prop used throughout the app.
export default function Img({ fill, priority, sizes, className = "", style, alt = "", ...rest }) {
  if (fill) {
    return (
      <img
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className={`absolute inset-0 h-full w-full ${className}`}
        style={style}
        {...rest}
      />
    );
  }
  return <img alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" className={className} style={style} {...rest} />;
}
