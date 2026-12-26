"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Box,
  Typography,
  TextField,
  Button,
  Alert,
  CircularProgress,
  InputAdornment,
  IconButton,
} from "@mui/material";
import {
  Visibility,
  VisibilityOff,
  Email as EmailIcon,
  Lock as LockIcon,
  Login as LoginIcon,
} from "@mui/icons-material";
import { authPalette } from "@/lib/theme-constants";
import { AuthShell } from "@/components/auth/AuthShell";

const { clay: CLAY, ink: INK, muted: MUTED, line: LINE } = authPalette;

const fieldSx = {
  mb: 2.5,
  "& .MuiOutlinedInput-root": {
    borderRadius: "12px",
    backgroundColor: "#0e2a3f",
    "& fieldset": { borderColor: LINE },
    "&:hover fieldset": { borderColor: "#6f8ca3" },
    "&.Mui-focused fieldset": { borderColor: CLAY, borderWidth: "2px" },
  },
  "& .MuiInputLabel-root": { color: MUTED },
  "& .MuiInputLabel-root.Mui-focused": { color: CLAY },
  "& .MuiInputBase-input": { color: INK },
};

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Login failed");
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <Box component="form" onSubmit={handleSubmit}>
        <Typography component="h1" sx={{ fontSize: "1.5rem", fontWeight: 600, color: INK }}>
          Sign in
        </Typography>
        <Typography sx={{ mt: 0.5, mb: 3, fontSize: "0.9375rem", color: MUTED }}>
          Stock research and portfolio tracking on your own computer.
        </Typography>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}

        <TextField
          fullWidth
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          autoFocus
          sx={fieldSx}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <EmailIcon sx={{ color: "#9db1c2", fontSize: 20 }} />
                </InputAdornment>
              ),
            },
          }}
        />
        <TextField
          fullWidth
          label="Password"
          type={showPassword ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          sx={fieldSx}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <LockIcon sx={{ color: "#9db1c2", fontSize: 20 }} />
                </InputAdornment>
              ),
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    onClick={() => setShowPassword(!showPassword)}
                    edge="end"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    sx={{ color: "#9db1c2" }}
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />

        <Button
          type="submit"
          fullWidth
          disabled={loading}
          sx={{
            mt: 1,
            py: 1.5,
            borderRadius: "9999px",
            background: CLAY,
            color: "#071b2b",
            fontSize: "0.95rem",
            fontWeight: 600,
            textTransform: "none",
            boxShadow: "none",
            "&:hover": { background: "#ffa183", boxShadow: "none" },
            "&.Mui-disabled": { background: "rgba(180, 214, 240,0.12)", color: "#bccddb" },
          }}
        >
          {loading ? (
            <CircularProgress size={22} sx={{ color: "#071b2b" }} />
          ) : (
            <>
              <LoginIcon sx={{ fontSize: 18, mr: 1 }} />
              Sign in
            </>
          )}
        </Button>

        <Typography sx={{ mt: 3, fontSize: "0.875rem", color: MUTED }}>
          Research only. The app never places an order. Your data stays on this computer.
        </Typography>
      </Box>
    </AuthShell>
  );
}
