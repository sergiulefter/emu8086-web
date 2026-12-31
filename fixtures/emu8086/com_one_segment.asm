name "x"
page 60,132
title t
code segment
assume cs:code
org 100h
s: mov ax, offset v
ret
v db 1
code ends
end s
