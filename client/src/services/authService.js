import axios from "axios";

const API = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL}/api/auth`,
});


export const signup = (userData) => {
  return API.post("/signup", userData);
};

export const login = (userData) => {
  return API.post("/login", userData);
};