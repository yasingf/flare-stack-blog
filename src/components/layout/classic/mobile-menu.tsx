import { useEffect } from "react";
import { m } from "@/paraglide/messages";
import { Link, useLocation } from "@tanstack/react-router";
import { LogOut, UserIcon, X } from "lucide-react";
import type { NavOption, UserInfo } from "@/components/layout/layout-props";
import { Button } from "@/components/ui/button";
import { useClassicConfig } from "./classic-config";

interface MobileMenuProps {
  navOptions: Array<NavOption>;
  isOpen: boolean;
  onClose: () => void;
  user?: UserInfo;
  logout: () => Promise<void>;
}

export function MobileMenu({
  navOptions,
  isOpen,
  onClose,
  user,
  logout,
}: MobileMenuProps) {
  useEffect(() => {
    if (!isOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);
  const blogConfig = useClassicConfig();
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <div
      inert={!isOpen}
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-100 ${
        isOpen
          ? "opacity-100 pointer-events-auto"
          : "opacity-0 pointer-events-none"
      }`}
      style={{
        transition: `opacity 500ms cubic-bezier(0.25, 0.1, 0.25, 1)`,
      }}
    >
      {/* Backdrop */}
      <div
        className={`absolute inset-0 bg-background/90 backdrop-blur-3xl backdrop-saturate-150 ${
          isOpen ? "scale-100" : "scale-105"
        }`}
        style={{
          transition: `all 600ms cubic-bezier(0.25, 0.1, 0.25, 1)`,
        }}
        onClick={onClose}
      />

      {/* Content Container */}
      <div
        className={`relative h-full w-full flex flex-col overflow-y-auto overscroll-contain p-8 md:p-20 [@media(max-height:540px)]:p-5 ${
          isOpen ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
        style={{
          transition: `all 600ms cubic-bezier(0.16, 1, 0.3, 1)`,
          transitionDelay: isOpen ? "100ms" : "0ms",
        }}
      >
        {/* Header */}
        <div className="flex justify-between items-center">
          <div className="flex flex-col">
            <span className="font-serif text-2xl font-bold tracking-tighter text-foreground">
              [ {blogConfig.name} ]
            </span>
          </div>
          <Button
            variant="plain"
            size="sm"
            onClick={onClose}
            aria-label={m.common_close()}
            className="w-12 h-12 rounded-full text-muted-foreground hover:text-foreground hover:bg-transparent transition-all"
          >
            <X size={24} strokeWidth={1.5} />
          </Button>
        </div>

        {/* Links: Terminal Style */}
        <nav className="flex-1 flex flex-col justify-center space-y-6 md:space-y-8 font-mono [@media(max-height:540px)]:space-y-3">
          {navOptions.map((item, idx) => (
            <a
              key={item.id}
              href={item.href}
              target={item.external ? "_blank" : undefined}
              rel={item.external ? "noreferrer" : undefined}
              onClick={onClose}
              className={`group flex items-center gap-4 ${
                isOpen
                  ? "translate-x-0 opacity-100"
                  : "-translate-x-12 opacity-0"
              }`}
              style={{
                transition: `all 700ms cubic-bezier(0.16, 1, 0.3, 1)`,
                transitionDelay: isOpen ? `${120 + idx * 70}ms` : "0ms",
              }}
            >
              {(() => {
                const isActive =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <>
                    <span
                      className={`text-sm md:text-base text-muted-foreground/50 transition-colors ${
                        isActive ? "text-accent" : "group-hover:text-accent"
                      }`}
                    >
                      &gt;_
                    </span>
                    <span className="text-3xl md:text-5xl [@media(max-height:540px)]:text-xl font-bold tracking-tight text-muted-foreground transition-all duration-[350ms] ease-[cubic-bezier(0.25,0.1,0.25,1)] group-hover:text-foreground group-hover:translate-x-2">
                      {item.label}
                      {isActive && (
                        <span className="animate-pulse ml-2 inline-block w-3 h-8 bg-accent -mb-1 align-middle" />
                      )}
                    </span>
                  </>
                );
              })()}
            </a>
          ))}

          {user?.role === "admin" && (
            <Link
              to="/admin"
              onClick={onClose}
              className={`group flex items-center gap-4 ${
                isOpen
                  ? "translate-x-0 opacity-100"
                  : "-translate-x-12 opacity-0"
              }`}
              style={{
                transition: `all 700ms cubic-bezier(0.16, 1, 0.3, 1)`,
                transitionDelay: isOpen
                  ? `${180 + navOptions.length * 70}ms`
                  : "0ms",
              }}
            >
              <span className="text-sm md:text-base text-muted-foreground/50 group-hover:text-accent transition-colors">
                &gt;_
              </span>
              <span className="text-3xl md:text-5xl font-bold tracking-tight text-muted-foreground group-hover:text-foreground group-hover:translate-x-2 transition-all duration-[350ms] ease-[cubic-bezier(0.25,0.1,0.25,1)]">
                后台管理
              </span>
            </Link>
          )}
        </nav>

        {/* Footer: User Info / Login */}
        <div
          className={`border-t border-border/20 pt-8 ${
            isOpen ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
          }`}
          style={{
            transition: `all 600ms cubic-bezier(0.16, 1, 0.3, 1)`,
            transitionDelay: isOpen ? "500ms" : "0ms",
          }}
        >
          {user ? (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-muted overflow-hidden">
                  {user.image ? (
                    <img
                      src={user.image}
                      alt={user.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex items-center justify-center w-full h-full">
                      <UserIcon size={16} />
                    </div>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-mono text-sm text-foreground">
                    @{user.name}
                  </span>
                  <Link
                    to="/profile"
                    onClick={onClose}
                    className="text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground text-left"
                  >
                    个人资料
                  </Link>
                </div>
              </div>

              <button
                onClick={async () => {
                  await logout();
                  onClose();
                }}
                className="text-muted-foreground hover:text-destructive transition-colors"
              >
                <LogOut size={20} strokeWidth={1.5} />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              onClick={onClose}
              className="group flex items-center gap-2 font-mono text-xl md:text-2xl text-muted-foreground hover:text-foreground transition-colors"
            >
              <span>$ login</span>
              <span className="w-2.5 h-5 bg-foreground opacity-0 group-hover:opacity-100 animate-pulse transition-opacity" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
