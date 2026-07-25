import { createContext, useContext, useEffect, useState } from "react";

const AuthContext = createContext(null);

const DEMO_USER = {
  username: "nurse",
  name: "Nurse Priya",
  role: "Healthcare Worker",
  clinic: "RuralCare Community Clinic",
};

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Restore login session when app starts
  useEffect(() => {
    const storedUser = localStorage.getItem("ruralcare_user");

    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (error) {
        localStorage.removeItem("ruralcare_user");
      }
    }

    setLoading(false);
  }, []);

  const login = (username, password) => {
    const cleanUsername = username.trim().toLowerCase();

    if (
      cleanUsername === "nurse" &&
      password === "ruralcare123"
    ) {
      localStorage.setItem(
        "ruralcare_user",
        JSON.stringify(DEMO_USER)
      );

      setUser(DEMO_USER);

      return {
        success: true,
      };
    }

    return {
      success: false,
      message: "Invalid username or password.",
    };
  };

  const logout = () => {
    localStorage.removeItem("ruralcare_user");
    setUser(null);
  };

  const value = {
    user,
    login,
    logout,
    isAuthenticated: Boolean(user),
    loading,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside an AuthProvider"
    );
  }

  return context;
}

export default AuthProvider;